import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ITEM_DEFS,
  getItemDef,
  type GridItem,
} from '../../src/shared/items';
import { ItemCard } from '../../src/ui/inventory/ItemCard';
import { DragGhost, type DragGhostProps } from '../../src/ui/inventory/DragGhost';
import { makeItem } from './helpers';

const CELL = 40;

function gridItem(
  instanceId: string,
  defId: string,
  x = 0,
  y = 0,
): GridItem {
  return { instance: makeItem(instanceId, defId), x, y };
}

/** Wrapper do `ItemIcon` é o único `span[style]` do card/ghost. */
function iconWrapper(root: ParentNode): HTMLElement {
  const wrapper = root.querySelector('span[style]');
  if (!wrapper) {
    throw new Error('Wrapper do ItemIcon não encontrado');
  }
  return wrapper as HTMLElement;
}

describe('P5.10 — ItemCard retangular (ícones proporcionais ao footprint)', () => {
  const rectangular: ReadonlyArray<readonly [string, number, number]> = [
    ['weapon_sniper', 176, 32],
    ['weapon_shotgun', 141, 32],
    ['weapon_pistol', 70, 32],
    ['weapon_carbine', 106, 64],
    ['item_medkit_large', 70, 32],
  ];

  it('aplica width≈88% e height≈80% da célula em armas/itens retangulares (nunca 15×15)', () => {
    for (const [defId, expectedWidth, expectedHeight] of rectangular) {
      const def = getItemDef(defId);
      expect(def, defId).toBeDefined();
      const { container, unmount } = render(
        <ItemCard
          item={gridItem(`p510-card-${defId}`, defId)}
          def={def}
          cellSize={CELL}
        />,
      );
      const button = container.querySelector('button');
      expect(button, defId).not.toBeNull();
      const icon = iconWrapper(button!);

      expect(icon.style.width, defId).toBe(`${expectedWidth}px`);
      expect(icon.style.height, defId).toBe(`${expectedHeight}px`);
      expect(icon.style.width, defId).not.toBe('15px');
      expect(icon.style.height, defId).not.toBe('15px');
      expect(button?.querySelector('img')?.className, defId).toContain(
        'object-contain',
      );
      unmount();
    }
  });

  it('em h===1 usa p-0, nome em overlay discreto e oculta a categoria', () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ['weapon_sniper', 'Rifle Sniper 7.62', 'ARMA'],
      ['weapon_shotgun', 'Shotgun 12g', 'ARMA'],
      ['weapon_pistol', 'Pistola', 'ARMA'],
      ['item_medkit_large', 'Medkit', 'CONS'],
    ];

    for (const [defId, visibleName, categoryLabel] of cases) {
      const { container, unmount } = render(
        <ItemCard
          item={gridItem(`p510-h1-${defId}`, defId)}
          def={ITEM_DEFS[defId as keyof typeof ITEM_DEFS]}
          cellSize={CELL}
        />,
      );
      const button = container.querySelector('button')!;

      expect(button.className, defId).toMatch(/(?:^| )p-0(?: |$)/);
      const overlay = within(button).getByText(visibleName);
      expect(overlay.className, defId).toContain('absolute');
      expect(overlay.className, defId).toContain('top-0.5');
      expect(overlay.className, defId).toContain('left-1');
      expect(overlay.className, defId).toContain('pointer-events-none');
      expect(within(button).queryByText(categoryLabel), defId).toBeNull();
      expect(button.textContent, defId).not.toContain(categoryLabel);
      unmount();
    }
  });

  it('preserva aria-label, title (com instanceId), posição/footprint do botão e handlers', () => {
    const item = gridItem('p510-sniper', 'weapon_sniper', 1, 2);
    const onSelect = vi.fn();
    const onDoubleClick = vi.fn();
    const onPointerDown = vi.fn();

    render(
      <ItemCard
        item={item}
        def={ITEM_DEFS.weapon_sniper}
        cellSize={CELL}
        onSelect={onSelect}
        onDoubleClick={onDoubleClick}
        onPointerDown={onPointerDown}
      />,
    );

    const button = screen.getByRole('button', {
      name: 'Rifle Sniper 7.62, ARMA, quantidade 1',
    }) as HTMLButtonElement;
    expect(button.title).toBe(
      'Rifle Sniper 7.62 · ×1 · 5×1 · p510-sniper',
    );
    // Footprint 5×1 em célula 40 px, posicionado em (1,2) com 1 px de recuo.
    expect(button.style.left).toBe('41px');
    expect(button.style.top).toBe('81px');
    expect(button.style.width).toBe('198px');
    expect(button.style.height).toBe('38px');
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.pointerDown(button, { pointerId: 1, button: 0 });
    fireEvent.click(button);
    fireEvent.doubleClick(button);

    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(onPointerDown.mock.calls[0]?.[0]).toBe(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(item);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    expect(onDoubleClick).toHaveBeenCalledWith(item);
  });

  it('card não-h1 (3×2) mantém nome, selo de footprint e categoria', () => {
    render(
      <ItemCard
        item={gridItem('p510-carbine', 'weapon_carbine')}
        def={ITEM_DEFS.weapon_carbine}
        cellSize={CELL}
      />,
    );
    const button = screen.getByRole('button', {
      name: 'Carabina 5.56, ARMA, quantidade 1',
    });
    expect(button.className).toMatch(/(?:^| )p-1(?: |$)/);
    expect(within(button).getByText('3×2')).toBeTruthy();
    expect(button.textContent).toContain('ARMA');
    expect(within(button).getByText('Carabina 5.56')).toBeTruthy();
    const icon = iconWrapper(button);
    expect(icon.style.width).toBe('106px');
    expect(icon.style.height).toBe('64px');
  });

  it('item quadrado (2×2) preserva o caminho legado com ícone quadrado por size', () => {
    render(
      <ItemCard
        item={gridItem('p510-smg', 'weapon_smg')}
        def={ITEM_DEFS.weapon_smg}
        cellSize={CELL}
      />,
    );
    const button = screen.getByRole('button', {
      name: 'SMG 9mm, ARMA, quantidade 1',
    });
    const icon = iconWrapper(button);
    // iconSize legado = round(min(80*0.76, (80-18)*0.76)) = 47.
    expect(icon.style.width).toBe('47px');
    expect(icon.style.height).toBe('47px');
  });
});

function ghostProps(overrides: Partial<DragGhostProps> = {}): DragGhostProps {
  return {
    clientX: 120,
    clientY: 80,
    grabOffsetX: 12,
    grabOffsetY: 8,
    width: 200,
    height: 40,
    name: 'Rifle Sniper 7.62',
    defId: 'weapon_sniper',
    category: 'weapon',
    quantity: 1,
    weightLabel: '5.4 KG',
    footprintLabel: '5×1',
    footprint: { w: 5, h: 1 },
    kind: 'move',
    ...overrides,
  };
}

describe('P5.10 — DragGhost (footprint retangular/compacto/quadrado)', () => {
  it('footprint 5×1 retangular: ícone 88%×80%, layout compacto e overlay do nome', () => {
    const { container } = render(<DragGhost {...ghostProps()} />);
    const root = container.firstElementChild as HTMLElement;

    expect(root.tagName).toBe('DIV');
    expect(root.className).toContain('fixed');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.style.left).toBe('108px');
    expect(root.style.top).toBe('72px');
    expect(root.style.width).toBe('200px');
    expect(root.style.height).toBe('40px');

    const icon = iconWrapper(root);
    expect(icon.style.width).toBe('176px');
    expect(icon.style.height).toBe('32px');

    const name = within(root).getByText('Rifle Sniper 7.62');
    expect(name.className).toContain('absolute');
    expect(name.className).toContain('left-1');
    expect(name.className).toContain('top-0.5');
    expect(name.className).toContain('pointer-events-none');
    expect(root.textContent).not.toContain('ARMA');
    expect(root.textContent).toContain('SOLTAR · 5.4 KG');
  });

  it('dropToGround preserva LARGAR NO CHÃO e root fixed/aria-hidden', () => {
    const { container } = render(
      <DragGhost
        {...ghostProps({
          footprint: { w: 4, h: 1 },
          footprintLabel: '4×1',
          width: 160,
          height: 40,
          name: 'Shotgun 12g',
          defId: 'weapon_shotgun',
          dropToGround: true,
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;

    expect(root.className).toContain('fixed');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(within(root).getByText('LARGAR NO CHÃO')).toBeTruthy();
    const icon = iconWrapper(root);
    expect(icon.style.width).toBe('141px');
    expect(icon.style.height).toBe('32px');
    expect(within(root).getByText('Shotgun 12g')).toBeTruthy();
    expect(root.textContent).not.toContain('ARMA');
  });

  it('footprint 3×2 retangular não-compacto usa ícone proporcional e mantém categoria', () => {
    const { container } = render(
      <DragGhost
        {...ghostProps({
          width: 120,
          height: 80,
          footprint: { w: 3, h: 2 },
          footprintLabel: '3×2',
          name: 'Carabina 5.56',
          defId: 'weapon_carbine',
          weightLabel: '3.1 KG',
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;

    expect(root.className).toContain('fixed');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    const icon = iconWrapper(root);
    expect(icon.style.width).toBe('106px');
    expect(icon.style.height).toBe('64px');
    const name = within(root).getByText('Carabina 5.56');
    expect(name.className).not.toContain('absolute');
    expect(root.textContent).toContain('ARMA · 3.1 KG');
    expect(root.textContent).toContain('SOLTAR');
  });

  it('footprint quadrado 2×2 preserva o ícone quadrado legado', () => {
    const { container } = render(
      <DragGhost
        {...ghostProps({
          width: 80,
          height: 80,
          footprint: { w: 2, h: 2 },
          footprintLabel: '2×2',
          name: 'SMG 9mm',
          defId: 'weapon_smg',
          weightLabel: '2.6 KG',
        })}
      />,
    );
    const root = container.firstElementChild as HTMLElement;

    expect(root.className).toContain('fixed');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    const icon = iconWrapper(root);
    expect(icon.style.width).toBe('44px');
    expect(icon.style.height).toBe('44px');
    expect(root.textContent).toContain('ARMA · 2.6 KG');
  });
});
