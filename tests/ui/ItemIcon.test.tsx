import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ITEM_ASSET_MAP } from '../../src/ui/inventory/itemAssetMap';
import { ItemIcon } from '../../src/ui/components/ItemIcon';

describe('ItemIcon — arte HD 3× com fallback seguro', () => {
  it('renderiza o PNG do catálogo para um defId conhecido', () => {
    const { container } = render(<ItemIcon defId="item_medkit" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('assets/ui/icons/icon_medkit.png');
    expect(img?.getAttribute('draggable')).toBe('false');
  });

  it('cobre todos os 19 itens mapeados com uma imagem', () => {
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
