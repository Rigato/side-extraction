/**
 * P5.3 — cobertura de UI para os 5 tiers de mochila, o Mini-Drone e o teto de
 * peso da Bancada. Nenhum asset/catálogo é alterado: os ícones P5.3 já estão
 * publicados no catálogo HD 3× e o fallback geométrico segue coberto à parte.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ITEM_DEFS } from '../../src/shared/items';
import { CraftingPanel } from '../../src/ui/base/CraftingPanel';
import { ItemDetails } from '../../src/ui/inventory/ItemDetails';
import {
  PET_SAFE_LOCKED_REASON,
  PET_SAFE_LOCKED_TITLE,
  PetSafePanel,
} from '../../src/ui/inventory/PetSafePanel';
import { InventoryWorkspace } from '../../src/ui/inventory/InventoryWorkspace';
import { makeGrid, makeInventoryState, makeItem } from './helpers';

const BACKPACK_TIERS: ReadonlyArray<{
  defId: string;
  name: string;
  grid: string;
}> = [
  { defId: 'equip_backpack_pouch', name: 'Pochete Improvisada', grid: '3×3' },
  { defId: 'equip_backpack_small', name: 'Mochila Compacta', grid: '5×4' },
  { defId: 'equip_backpack_basic', name: 'Mochila Tática', grid: '6×5' },
  { defId: 'equip_backpack_large', name: 'Mochila de Carga', grid: '8×6' },
  { defId: 'equip_backpack_expedition', name: 'Mochila de Expedição', grid: '10×7' },
];

function withBackpack(defId: string) {
  const base = makeInventoryState();
  return makeInventoryState({
    loadout: {
      ...base.loadout,
      equipment: {
        ...base.loadout.equipment!,
        backpack: makeItem(`p5-bag-${defId}`, defId),
      },
    },
  });
}

describe('PetSafePanel — estado travado/liberado (P5.3 #3)', () => {
  it('travado: sem grade interativa, sem seleção e com a instrução canônica', () => {
    const onSelect = vi.fn();
    const { container } = render(
      <PetSafePanel
        grid={makeGrid(2, 2, [])}
        cellSize={30}
        locked
        onSelectItem={onSelect}
      />,
    );

    const panel = screen.getByRole('region', { name: PET_SAFE_LOCKED_TITLE });
    expect(panel.getAttribute('data-pet-locked')).toBe('true');
    expect(document.body.textContent).toContain('BLOQUEADO');
    expect(document.body.textContent).toContain(PET_SAFE_LOCKED_REASON);
    expect(document.body.textContent).toContain(
      'COFRE SEGURO 2×2 · DISPONÍVEL APÓS FABRICAÇÃO',
    );
    expect(container.querySelectorAll('button')).toHaveLength(0);
    fireEvent.click(screen.getByText(PET_SAFE_LOCKED_REASON));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('liberado:grade 2×2, contador e selection voltam', () => {
    const onSelect = vi.fn();
    render(
      <PetSafePanel
        grid={makeGrid(2, 2, [])}
        cellSize={30}
        onSelectItem={onSelect}
      />,
    );

    expect(screen.getByRole('region', { name: 'Cofre pet (seguro)' })).toBeTruthy();
    expect(document.body.textContent).toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).toContain('2×2 · 0/4 CÉLULAS');
    expect(screen.getByRole('img', { name: 'Cofre seguro do companion' })).toBeTruthy();
  });
});

describe('Mochilas P5.3 — 5 tiers na faixa de equipamento e nos detalhes', () => {
  it('cada tier aparece com nome e grade interna corretos no equipamento', () => {
    for (const tier of BACKPACK_TIERS) {
      const { unmount } = render(
        <InventoryWorkspace state={withBackpack(tier.defId)} cellSize={30} />,
      );
      const card = screen.getByRole('button', {
        name: new RegExp(`^MOCHILA: ${tier.name}`),
      });
      expect(card.getAttribute('title'), tier.defId).toContain(tier.grid);
      unmount();
    }
  });

  it('todas ocupam 1×1 guardadas e expõem a capacidade interna nos detalhes', () => {
    for (const tier of BACKPACK_TIERS) {
      const { container, unmount } = render(
        <ItemDetails
          item={{ instance: makeItem(`p5-detail-${tier.defId}`, tier.defId), x: 0, y: 0 }}
          def={ITEM_DEFS[tier.defId]}
        />,
      );
      expect(container.textContent, tier.defId).toContain('GRADE1×1');
      expect(container.textContent, tier.defId).toContain(`CAPACIDADEgrade ${tier.grid}`);
      unmount();
    }
  });

  it('capacidades nominais por tier seguem o contrato (12/18/25/33/42 kg)', () => {
    expect(
      BACKPACK_TIERS.map((tier) => ITEM_DEFS[tier.defId]?.equipment?.carryCapacityKg),
    ).toEqual([12, 18, 25, 33, 42]);
  });
});

describe('CraftingPanel — teto de peso acompanha a mochila equipada (P5.3)', () => {
  // Stash lotada (96 keycards) força a entrega na mochila; os ingredientes
  // ficam nela para que o consumo libere espaço antes do cálculo de peso.
  const fullStash = makeGrid(
    12,
    8,
    Array.from({ length: 96 }, (_, index) => ({
      instance: makeItem(`p5-full-${index}`, 'item_keycard'),
      x: index % 12,
      y: Math.floor(index / 12),
    })),
  );
  const ingredients = makeGrid(8, 6, [
    { instance: makeItem('p5-scrap-a', 'loot_scrap'), x: 0, y: 0 },
    { instance: makeItem('p5-scrap-b', 'loot_scrap'), x: 1, y: 0 },
  ]);

  function stateWith(defId: string, kg: number) {
    return makeInventoryState({
      stash: fullStash,
      backpack: ingredients,
      // 2 sucatas ⇒ 2,4 kg na mochila; 42,4 − 2,4 = 40 kg de cinto/equipamento.
      weight: { kg, maxKg: 48, ratio: kg / 48, band: 'light' },
      loadout: withBackpack(defId).loadout,
    });
  }

  it('pochete (12 kg) recusa craft por peso; expedição (42 kg) libera o mesmo craft', () => {
    const { rerender } = render(
      <CraftingPanel state={stateWith('equip_backpack_pouch', 42.4)} />,
    );
    const button = () =>
      screen.getByRole('button', {
        name: 'Fabricar Munição 9mm ×30',
      }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    expect(document.body.textContent).toContain('PESO EXCEDIDO');

    rerender(
      <CraftingPanel state={stateWith('equip_backpack_expedition', 42.4)} />,
    );
    expect(button().disabled).toBe(false);
  });

  it('Mini-Drone já fabricado aparece travado e não emite cmd:craftItem', () => {
    const materials: Array<{ instance: ReturnType<typeof makeItem>; x: number; y: number }> = [];
    let index = 0;
    const add = (defId: string, count: number) => {
      for (let offset = 0; offset < count; offset += 1) {
        materials.push({
          instance: makeItem(`p5-pet-${defId}-${offset}`, defId),
          x: index % 12,
          y: Math.floor(index / 12) * 2,
        });
        index += 1;
      }
    };
    add('loot_scrap', 12);
    add('loot_electronics', 8);
    add('loot_medsupplies', 4);
    const state = makeInventoryState({
      stash: makeGrid(12, 8, materials),
      backpack: makeGrid(8, 6, []),
      petUnlocked: true,
    });
    render(<CraftingPanel state={state} />);

    const drone = screen.getByRole('button', {
      name: "Fabricar Mini-Drone 'Mula-01' ×1",
    }) as HTMLButtonElement;
    expect(drone.disabled).toBe(true);
    expect(document.body.textContent).toContain('MINI-DRONE JÁ FABRICADO');
  });
});
