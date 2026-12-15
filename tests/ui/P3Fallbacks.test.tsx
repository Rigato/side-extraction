/**
 * Fallback/presença das 8 chaves P3 exclusivas de UI (retratos e ícones).
 *
 * O mesmo componente é renderizado duas vezes: com um catálogo sem as chaves
 * (ramo de hoje, SVG obrigatório) e com um catálogo sintético contendo as 24
 * chaves P3 (ramo futuro, PNG do catálogo). Nenhum `it.skip`: os dois ramos
 * são sempre executados, o que prova que a publicação do lote não quebra a UI.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import type { AssetCatalog } from '../../src/shared/assets';
import { gameBus } from '../../src/shared/gameBus';
import { CraftingPanel } from '../../src/ui/base/CraftingPanel';
import { ExpansionPanel } from '../../src/ui/base/ExpansionPanel';
import { NpcPortrait } from '../../src/ui/base/NpcPortrait';
import { CatalogIcon } from '../../src/ui/components/CraftIcons';
import { ItemIcon } from '../../src/ui/components/ItemIcon';
import { makeInventoryState } from './helpers';
import {
  P3_KEYS,
  catalogWithoutP3,
  p3SyntheticCatalog,
  p3SyntheticEntry,
  type ExpectedP3,
} from '../p3Contract';

const REAL = validateCatalog(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
  ),
);
const WITHOUT_P3 = catalogWithoutP3(REAL);
const WITH_P3 = p3SyntheticCatalog(REAL);

function publish(catalog: AssetCatalog): void {
  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

const PORTRAITS: readonly ExpectedP3[] = P3_KEYS.filter(
  (entry) => entry.fallback === 'npcPortrait',
);
const CATALOG_ICONS: readonly ExpectedP3[] = P3_KEYS.filter(
  (entry) => entry.fallback === 'catalogIcon',
);

describe('P3 UI — retratos (ui_portrait_*)', () => {
  it('SVG quando a chave não está publicada; PNG lógico quando o lote entra', () => {
    expect(PORTRAITS.map((entry) => entry.key)).toEqual([
      'ui_portrait_mechanic',
      'ui_portrait_medic',
      'ui_portrait_pet_handler',
    ]);

    publish(WITHOUT_P3);
    const absent = PORTRAITS.map((expected) =>
      render(
        <NpcPortrait
          portraitKey={expected.key}
          alt={`Retrato ${expected.key}`}
        />,
      ),
    );
    for (const expected of PORTRAITS) {
      const image = screen.getByRole('img', { name: `Retrato ${expected.key}` });
      expect(image.tagName.toLowerCase(), expected.key).toBe('svg');
    }
    absent.forEach((renderResult) => renderResult.unmount());

    publish(WITH_P3);
    const present = PORTRAITS.map((expected) =>
      render(
        <NpcPortrait
          portraitKey={expected.key}
          alt={`Retrato ${expected.key}`}
        />,
      ),
    );
    for (const expected of PORTRAITS) {
      const image = screen.getByRole('img', { name: `Retrato ${expected.key}` });
      expect(image.tagName.toLowerCase(), expected.key).toBe('img');
      expect((image as HTMLImageElement).getAttribute('src'), expected.key).toContain(
        p3SyntheticEntry(expected).path,
      );
    }
    present.forEach((renderResult) => renderResult.unmount());
  });
});

describe('P3 UI — consumidores em produção dos retratos', () => {
  it('BANCADA e CONSTRUÇÃO exibem mechanic/pet_handler do catálogo publicado', () => {
    publish(REAL);
    const bench = render(<CraftingPanel state={makeInventoryState()} />);
    const expansion = render(<ExpansionPanel state={makeInventoryState()} />);

    for (const [alt, key] of [
      ['Retrato do mecânico', 'ui_portrait_mechanic'],
      ['Retrato da especialista em drones', 'ui_portrait_pet_handler'],
    ] as const) {
      const image = screen.getByRole('img', { name: alt }) as HTMLImageElement;
      expect(image.tagName.toLowerCase(), key).toBe('img');
      expect(image.getAttribute('src'), key).toContain(REAL.assets[key]!.path);
      // Dimensões lógicas do catálogo — nunca o frame físico 3× (288×336).
      expect(image.getAttribute('width'), key).toBe('96');
      expect(image.getAttribute('height'), key).toBe('112');
    }

    bench.unmount();
    expansion.unmount();
  });

  it('sem as chaves P3 os mesmos painéis caem na silhueta SVG', () => {
    publish(WITHOUT_P3);
    const bench = render(<CraftingPanel state={makeInventoryState()} />);
    const expansion = render(<ExpansionPanel state={makeInventoryState()} />);

    for (const alt of [
      'Retrato do mecânico',
      'Retrato da especialista em drones',
    ]) {
      expect(screen.getByRole('img', { name: alt }).tagName.toLowerCase(), alt).toBe(
        'svg',
      );
    }

    bench.unmount();
    expansion.unmount();
  });
});

describe('P3 UI — ícones técnicos (CatalogIcon)', () => {
  it('glyph para icon_skill_*/icon_quick_stack ausentes e PNG quando publicados', () => {
    expect(CATALOG_ICONS.map((entry) => entry.key)).toEqual([
      'icon_skill_combat',
      'icon_skill_logistics',
      'icon_skill_survival',
      'icon_quick_stack',
    ]);

    publish(WITHOUT_P3);
    const absent = CATALOG_ICONS.map((expected) =>
      render(
        <CatalogIcon
          iconKey={expected.key}
          alt={`Ícone ${expected.key}`}
          width={32}
          height={32}
          fallback={<span data-testid={`fallback-${expected.key}`} />}
        />,
      ),
    );
    for (const expected of CATALOG_ICONS) {
      expect(screen.getByTestId(`fallback-${expected.key}`), expected.key).toBeDefined();
      expect(screen.queryByAltText(`Ícone ${expected.key}`), expected.key).toBeNull();
    }
    absent.forEach((renderResult) => renderResult.unmount());

    publish(WITH_P3);
    const present = CATALOG_ICONS.map((expected) =>
      render(
        <CatalogIcon
          iconKey={expected.key}
          alt={`Ícone ${expected.key}`}
          width={32}
          height={32}
          fallback={<span data-testid={`fallback-${expected.key}`} />}
        />,
      ),
    );
    for (const expected of CATALOG_ICONS) {
      const image = screen.getByAltText(`Ícone ${expected.key}`);
      expect((image as HTMLImageElement).getAttribute('src'), expected.key).toContain(
        p3SyntheticEntry(expected).path,
      );
      expect(screen.queryByTestId(`fallback-${expected.key}`), expected.key).toBeNull();
    }
    present.forEach((renderResult) => renderResult.unmount());
  });
});

describe('P3 UI — passe da Arena (ItemIcon)', () => {
  it('desenha SVG sem icon_arena_pass e o PNG do catálogo quando publicado', () => {
    publish(WITHOUT_P3);
    const absent = render(<ItemIcon defId="item_arena_pass" />);
    expect(absent.container.querySelector('img')).toBeNull();
    expect(absent.container.querySelector('svg')).not.toBeNull();
    absent.unmount();

    publish(WITH_P3);
    const present = render(<ItemIcon defId="item_arena_pass" />);
    expect(
      present.container.querySelector('img')?.getAttribute('src'),
    ).toContain('assets/ui/icons/icon_arena_pass.png');
    present.unmount();
  });
});
