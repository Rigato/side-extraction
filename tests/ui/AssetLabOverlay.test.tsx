import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import { modCatalogKey } from '../../src/game/entities/weapons/weaponMountResolution';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { MOD_DEFS } from '../../src/shared/weapons';
import { AssetLabOverlay } from '../../src/ui/lab/AssetLabOverlay';
import {
  LAB_MOD_PRESETS,
  LAB_MOD_PRESET_LABEL,
  LAB_MOD_PRESET_ORDER,
} from '../../src/ui/lab/labModPresets';
import {
  P3_KEYS,
  p3SyntheticCatalog,
} from '../p3Contract';
import { P4_KEYS } from '../p4Contract';

const catalog = validateCatalog(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
  ),
);

const P1_KEYS = [
  'pet_companion_idle',
  'pet_companion_move',
  'prop_extraction_terminal_idle',
  'prop_extraction_terminal_active',
  'icon_pet_safe',
  'icon_workbench',
  'icon_disassemble',
] as const;

/** As 20 chaves P2-B auditadas em `tests/p2bAssets.test.ts`. */
const P2B_KEYS = [
  'char_heavy_body',
  'char_heavy_backpack',
  'char_heavy_foot',
  'char_heavy_hand',
  'char_researcher_body',
  'char_researcher_backpack',
  'char_researcher_foot',
  'char_researcher_hand',
  'enemy_mutant_stalker_idle',
  'enemy_mutant_stalker_move',
  'enemy_mutant_brute_idle',
  'enemy_mutant_brute_move',
  'fx_anomaly_electric_1',
  'fx_anomaly_electric_2',
  'fx_anomaly_thermal_1',
  'fx_anomaly_thermal_2',
  'boss_warden_body',
  'boss_warden_backpack',
  'boss_warden_foot',
  'boss_warden_hand',
] as const;

/** As 24 chaves P2-C auditadas em `tests/p2cAssets.test.ts` (8 por bioma). */
const P2C_KEYS = [
  // Mall
  'tile_mall_floor',
  'tile_mall_wall',
  'tile_mall_platform',
  'bg_mall_storefront',
  'prop_mall_kiosk',
  'prop_mall_neon_sign',
  'prop_mall_mannequin',
  'fx_mall_glass_shatter',
  // Metro
  'tile_metro_floor',
  'tile_metro_wall',
  'tile_metro_platform',
  'bg_metro_tunnel',
  'prop_metro_turnstile',
  'prop_metro_car_wreck',
  'prop_water_electrified_1',
  'prop_water_electrified_2',
  // Labs
  'tile_labs_floor',
  'tile_labs_wall',
  'tile_labs_platform',
  'bg_labs_containment',
  'prop_labs_cryo_pod',
  'prop_labs_console',
  'fx_gas_cloud_1',
  'fx_gas_cloud_2',
] as const;

/** As 19 chaves P2-A auditadas em `tests/p2Assets.test.ts`. */
const P2_KEYS = [
  'weapon_carbine',
  'weapon_rifle',
  'weapon_sniper',
  'weapon_grenade_launcher',
  'mod_stock_light',
  'mod_stock_heavy',
  'fx_breach_charge',
  'icon_ammo_556',
  'icon_ammo_762',
  'icon_ammo_40mm',
  'icon_breach_charge',
  'icon_armor_light',
  'icon_armor_heavy',
  'icon_belt_t2',
  'icon_belt_t3',
  'icon_backpack_small',
  'icon_backpack_large',
  'icon_helmet_tactical',
  'icon_gas_mask',
] as const;

function publishRealCatalog(): void {
  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

// Renderizar o catálogo real (200 cards) em jsdom é lento num runner de 2 vCPUs:
// timeout explícito evita flakiness nos testes com múltiplos cliques.
describe('Asset Lab — cards das 7 chaves P1', { timeout: 20_000 }, () => {
  it('publica um card por chave, com dimensão lógica legível', () => {
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const key of P1_KEYS) {
      const entry = catalog.assets[key]!;
      expect(
        screen.getByTitle(`${key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${key}`,
      ).toBeDefined();
    }
  });

  it('publica um card por chave P2-A, com dimensão lógica legível', () => {
    expect(P2_KEYS).toHaveLength(19);
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const key of P2_KEYS) {
      const entry = catalog.assets[key]!;
      expect(entry, `entrada do catálogo para ${key}`).toBeDefined();
      expect(
        screen.getByTitle(`${key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${key}`,
      ).toBeDefined();
    }
  });

  it('mostra cards das 20 chaves P2-B (heavy, researcher, mutantes, anomalias e boss)', () => {
    expect(P2B_KEYS).toHaveLength(20);
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const key of P2B_KEYS) {
      const entry = catalog.assets[key]!;
      expect(entry, `entrada ausente: ${key}`).toBeDefined();
      expect(
        screen.getByTitle(`${key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${key}`,
      ).toBeDefined();
    }
  });

  it('mostra cards das 24 chaves P2-C (mall, metro e labs) com dimensão lógica', () => {
    expect(P2C_KEYS).toHaveLength(24);
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const key of P2C_KEYS) {
      const entry = catalog.assets[key]!;
      expect(entry, `entrada ausente: ${key}`).toBeDefined();
      expect(
        screen.getByTitle(`${key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${key}`,
      ).toBeDefined();
    }
  });

  it('mostra cards das 14 chaves P4 publicadas (HD 3×) com dimensão lógica legível', () => {
    expect(P4_KEYS).toHaveLength(14);
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const expected of P4_KEYS) {
      const entry = catalog.assets[expected.key]!;
      expect(entry, `entrada ausente: ${expected.key}`).toBeDefined();
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(
        screen.getByTitle(`${entry.key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${expected.key}`,
      ).toBeDefined();
    }
  });

  it('com o catálogo real, renderiza todas as entradas atuais e declara o ramo P3 (sem skip)', () => {
    publishRealCatalog();
    render(<AssetLabOverlay />);

    for (const entry of Object.values(catalog.assets)) {
      expect(
        screen.getByTitle(`${entry.key} — ${entry.width}×${entry.height}`),
        `card do Lab para ${entry.key}`,
      ).toBeDefined();
    }

    const present = P3_KEYS.filter((expected) => catalog.assets[expected.key]);
    const absent = P3_KEYS.filter((expected) => !catalog.assets[expected.key]);
    expect(present.length + absent.length).toBe(24);
    for (const expected of present) {
      expect(
        screen.getByTitle(`${expected.key} — ${expected.width}×${expected.height}`),
        `card P3 publicado: ${expected.key}`,
      ).toBeDefined();
    }
    for (const expected of absent) {
      expect(
        screen.queryByTitle(`${expected.key} — ${expected.width}×${expected.height}`),
        `card P3 ainda não publicado: ${expected.key}`,
      ).toBeNull();
    }

    // Ramo que rodou, explícito e atrelado à contagem do catálogo:
    if (present.length === 24) {
      expect(Object.keys(catalog.assets).length).toBeGreaterThanOrEqual(184);
    } else {
      expect(Object.keys(catalog.assets).length).toBeLessThan(184);
      expect(absent.length).toBe(24 - present.length);
    }
  });

  it('com as 24 chaves P3 publicadas, o Lab mostra os cards e seleciona a chave canônica', () => {
    const future = p3SyntheticCatalog(catalog);
    gameBus.publishCatalog({ catalog: future, fallbackKeys: [], failedKeys: [] });
    const onSelect = vi.fn<(payload: { key: string | null }) => void>();
    const unsubscribe = gameBus.on('debug:selectAsset', onSelect);

    try {
      render(<AssetLabOverlay />);
      for (const expected of P3_KEYS) {
        const entry = future.assets[expected.key]!;
        expect(entry, `entrada sintética P3: ${expected.key}`).toBeDefined();
        expect(
          screen.getByTitle(`${entry.key} — ${entry.width}×${entry.height}`),
          `card do Lab para ${expected.key}`,
        ).toBeDefined();
      }

      const first = future.assets[P3_KEYS[0]!.key]!;
      fireEvent.click(
        screen.getByTitle(`${first.key} — ${first.width}×${first.height}`),
      );
      expect(onSelect).toHaveBeenCalledWith({ key: first.key });
    } finally {
      unsubscribe();
    }
  });

  it('expõe os novos previews de facção/rig P2-B no controle FACÇÃO', async () => {
    publishRealCatalog();
    const user = userEvent.setup({ delay: null });
    const calls: GameEventMap['debug:setFaction'][] = [];
    const unsubscribe = gameBus.on('debug:setFaction', (payload) => {
      calls.push(payload);
    });

    try {
      render(<AssetLabOverlay />);
      for (const [label, faction] of [
        ['HEAVY', 'heavy'],
        ['TECH', 'researcher'],
        ['STALK', 'mutant_stalker'],
        ['BRUTE', 'mutant_brute'],
        ['BOSS', 'boss_warden'],
      ] as const) {
        await user.click(screen.getByRole('button', { name: label }));
        expect(calls.at(-1)).toEqual({ faction });
      }
    } finally {
      unsubscribe();
    }
  });

  it('selecionar um card emite debug:selectAsset com a chave canônica', () => {
    publishRealCatalog();
    const onSelect = vi.fn<(payload: { key: string | null }) => void>();
    const unsubscribe = gameBus.on('debug:selectAsset', onSelect);

    try {
      render(<AssetLabOverlay />);
      const entry = catalog.assets['prop_extraction_terminal_active']!;
      fireEvent.click(screen.getByTitle(`${entry.key} — ${entry.width}×${entry.height}`));

      expect(onSelect).toHaveBeenCalledWith({ key: entry.key });
    } finally {
      unsubscribe();
    }
  });
});

describe('Asset Lab — presets de mod canônicos', { timeout: 20_000 }, () => {
  it('OFF/KIT/COMP/STOCK emitem defIds de MOD_DEFS, incluindo o 5º slot stock', async () => {
    publishRealCatalog();
    const user = userEvent.setup({ delay: null });
    const calls: GameEventMap['debug:setWeaponMods'][] = [];
    const unsubscribe = gameBus.on('debug:setWeaponMods', (payload) => {
      calls.push(payload);
    });

    try {
      render(<AssetLabOverlay />);
      for (const preset of LAB_MOD_PRESET_ORDER) {
        await user.click(
          screen.getByRole('button', { name: LAB_MOD_PRESET_LABEL[preset] }),
        );
      }

      expect(calls).toEqual(
        LAB_MOD_PRESET_ORDER.map((preset) => ({ mods: { ...LAB_MOD_PRESETS[preset] } })),
      );
      expect(calls[0]?.mods).toEqual({});
      expect(calls[1]?.mods).toMatchObject({
        muzzle: 'mod_suppressor',
        optic: 'mod_optic',
        underbarrel: 'mod_foregrip',
        magazine: 'mod_extended_mag',
        stock: 'mod_stock_light',
      });
      expect(calls[2]?.mods).toMatchObject({
        muzzle: 'mod_compensator',
        stock: 'mod_stock_heavy',
      });
      expect(calls[3]?.mods).toEqual({ stock: 'mod_stock_light' });

      // Nenhum id stale/chave de arte ("mod_silencer" etc.) vaza no evento.
      for (const { mods } of calls) {
        for (const value of Object.values(mods)) {
          const defId = value!;
          expect(MOD_DEFS[defId as keyof typeof MOD_DEFS], defId).toBeDefined();
          const key = modCatalogKey(defId);
          expect(key, defId).not.toBeNull();
          expect(catalog.assets[key!], defId).toBeDefined();
        }
      }
    } finally {
      unsubscribe();
    }
  });

  it('marca o preset ativo com aria-pressed e limpa no RESET VIEW', () => {
    publishRealCatalog();
    render(<AssetLabOverlay />);

    const comp = screen.getByRole('button', { name: 'COMP' });
    fireEvent.click(comp);
    expect(comp.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'RESET VIEW' }));
    expect(comp.getAttribute('aria-pressed')).toBe('false');
    expect(
      screen.getByRole('button', { name: 'OFF' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });
});
