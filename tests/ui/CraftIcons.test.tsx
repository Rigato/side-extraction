import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import type { AssetCatalog, CatalogReport } from '../../src/shared/assets';
import { gameBus } from '../../src/shared/gameBus';
import { CraftingPanel } from '../../src/ui/base/CraftingPanel';
import {
  CATALOG_ICON_KEYS,
  CatalogIcon,
  DisassembleGlyph,
  PetSafeIcon,
  WorkbenchGlyph,
} from '../../src/ui/components/CraftIcons';
import { DisassembleAction } from '../../src/ui/components/DisassembleAction';
import { makeInventoryState } from './helpers';

/** Catálogo real: os testes usam os mesmos path/dimensões do publicado. */
const realCatalog = validateCatalog(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
  ),
);

function publishIcons(keys: readonly string[], available = true): void {
  const assets: AssetCatalog['assets'] = {};
  for (const key of keys) {
    const entry = realCatalog.assets[key];
    if (!entry) {
      throw new Error(`asset ausente no catálogo: ${key}`);
    }
    assets[key] = { ...entry, available };
  }
  const catalog: AssetCatalog = {
    version: realCatalog.version,
    grid: realCatalog.grid,
    assets,
  };
  const report: CatalogReport = { catalog, fallbackKeys: [], failedKeys: [] };
  gameBus.publishCatalog(report);
}

function expectLogical32(image: HTMLElement): void {
  expect(image.tagName).toBe('IMG');
  expect(image.getAttribute('width')).toBe('32');
  expect(image.getAttribute('height')).toBe('32');
  expect(image.parentElement?.style.width).toBe('32px');
  expect(image.parentElement?.style.height).toBe('32px');
}

describe('CraftIcons — ícones lidos do catálogo com fallback', () => {
  it('usa o PNG do catálogo em 32×32 lógicos quando a chave está disponível', () => {
    publishIcons([CATALOG_ICON_KEYS.workbench]);
    render(
      <CatalogIcon
        iconKey={CATALOG_ICON_KEYS.workbench}
        alt="Bancada de trabalho"
        width={32}
        height={32}
        fallback={<WorkbenchGlyph />}
      />,
    );

    const image = screen.getByRole('img', { name: 'Bancada de trabalho' });
    expectLogical32(image);
    expect(image.getAttribute('src')).toContain('assets/ui/icons/icon_workbench.png');
  });

  it('desenha o SVG proporcional quando a chave está marcada como indisponível', () => {
    publishIcons([CATALOG_ICON_KEYS.workbench], false);
    render(
      <CatalogIcon
        iconKey={CATALOG_ICON_KEYS.workbench}
        alt="Bancada de trabalho"
        width={32}
        height={32}
        fallback={<WorkbenchGlyph />}
      />,
    );

    expect(screen.getByRole('img', { name: 'Bancada de trabalho' }).tagName).toBe('svg');
  });

  it('desenha o SVG quando a chave não existe no catálogo', () => {
    publishIcons([CATALOG_ICON_KEYS.workbench]);
    render(
      <CatalogIcon
        iconKey={CATALOG_ICON_KEYS.disassemble}
        alt="Desmontagem"
        width={32}
        height={32}
        fallback={<DisassembleGlyph />}
      />,
    );

    expect(screen.getByRole('img', { name: 'Desmontagem' }).tagName).toBe('svg');
  });

  it('fallback de desmontagem é um SVG com viewBox quadrado', () => {
    render(
      <CatalogIcon
        iconKey={CATALOG_ICON_KEYS.disassemble}
        alt="Desmontagem"
        width={16}
        height={16}
        fallback={<DisassembleGlyph />}
      />,
    );

    const glyph = screen.getByRole('img', { name: 'Desmontagem' });
    expect(glyph.tagName).toBe('svg');
    expect(glyph.getAttribute('viewBox')).toBe('0 0 48 48');
  });

  it('PetSafeIcon usa icon_pet_safe do catálogo e cai no SVG quando ausente', () => {
    publishIcons([CATALOG_ICON_KEYS.petSafe]);
    const { rerender } = render(<PetSafeIcon />);

    const image = screen.getByRole('img', { name: 'Cofre seguro do companion' });
    expectLogical32(image);
    expect(image.getAttribute('src')).toContain('assets/ui/icons/icon_pet_safe.png');

    publishIcons([CATALOG_ICON_KEYS.petSafe], false);
    rerender(<PetSafeIcon />);
    expect(
      screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName,
    ).toBe('svg');
  });

  it('a BANCADA lê o ícone da receita especial do catálogo, sem caminho hardcoded', () => {
    publishIcons([CATALOG_ICON_KEYS.petSafe]);
    render(<CraftingPanel state={makeInventoryState()} />);

    const image = screen.getByRole('img', {
      name: "Mini-Drone 'Mula-01'",
    }) as HTMLImageElement;
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('src')).toContain('assets/ui/icons/icon_pet_safe.png');
    // Dimensões lógicas do catálogo, nunca o frame físico 3× (96×96).
    expect(Number(image.getAttribute('width'))).toBeLessThanOrEqual(32);
    expect(Number(image.getAttribute('height'))).toBeLessThanOrEqual(32);
  });

  it('o botão DESMONTAR exibe o ícone compacto em 16×16 dentro do botão', () => {
    publishIcons([CATALOG_ICON_KEYS.disassemble]);
    render(<DisassembleAction instanceId="ui-scrap" itemLabel="Sucata" />);

    const image = screen.getByRole('img', { name: 'Desmontagem' });
    expect(image.tagName).toBe('IMG');
    expect(image.parentElement?.style.width).toBe('16px');
    expect(image.parentElement?.style.height).toBe('16px');
    expect(image.className).toContain('max-w-full');
    expect(image.className).toContain('max-h-full');
    expect(Number(image.getAttribute('width'))).toBeLessThanOrEqual(32);
    expect(Number(image.getAttribute('height'))).toBeLessThanOrEqual(32);
    expect(image.closest('button')).not.toBeNull();
    expect(image.getAttribute('src')).toContain('assets/ui/icons/icon_disassemble.png');
  });
});
