import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import { gameBus } from '../../src/shared/gameBus';
import { AssetLabOverlay } from '../../src/ui/lab/AssetLabOverlay';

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

function publishRealCatalog(): void {
  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

describe('Asset Lab — cards das 7 chaves P1', () => {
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
