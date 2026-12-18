/**
 * P5.3 — cobertura de UI para os 5 tiers de mochila, o Mini-Drone e o teto de
 * peso da Bancada. Nenhum asset/catálogo é alterado: os ícones P5.3 já estão
 * publicados no catálogo HD 3× e o fallback geométrico segue coberto à parte.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ITEM_DEFS, computeCarryCapacityKg } from '../../src/shared/items';
import { CraftingPanel } from '../../src/ui/base/CraftingPanel';
import { ItemDetails } from '../../src/ui/inventory/ItemDetails';
import {
  PET_SAFE_LOCKED_REASON,
  PET_SAFE_LOCKED_TITLE,
  PetSafePanel,
} from '../../src/ui/inventory/PetSafePanel';
import { InventoryWorkspace } from '../../src/ui/inventory/InventoryWorkspace';
import type { InventoryUiState } from '../../src/shared/state';
import { makeGrid, makeInventoryState, makeItem } from './helpers';

const BACKPACK_TIERS: ReadonlyArray<{
  defId: string;
  name: string;
  grid: string;
  bonus: number;
  total: number;
}> = [
  { defId: 'equip_backpack_pouch', name: 'Pochete Improvisada', grid: '3×3', bonus: 4, total: 18 },
  { defId: 'equip_backpack_small', name: 'Mochila Compacta', grid: '5×4', bonus: 8, total: 22 },
  { defId: 'equip_backpack_basic', name: 'Mochila Tática', grid: '6×5', bonus: 13, total: 27 },
  { defId: 'equip_backpack_large', name: 'Mochila de Carga', grid: '8×6', bonus: 20, total: 34 },
  { defId: 'equip_backpack_expedition', name: 'Mochila de Expedição', grid: '10×7', bonus: 28, total: 42 },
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

    const panel = screen.getByRole('region', { name: 'Cofre pet (seguro)' });
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain('COFRE PET');
    expect(panel.textContent).toContain('SEGURO');
    expect(panel.textContent).toContain('0/4');
    expect(panel.getAttribute('title')).toContain('NÃO CONTA NO PESO');
    expect(document.body.textContent).not.toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).not.toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).not.toContain('CÉLULAS');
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
      expect(container.textContent, tier.defId).toContain('CARGA');
      expect(container.textContent, tier.defId).toContain(`+${tier.bonus} kg`);
      unmount();
    }
  });

  it('bônus aditivos por tier (4/8/13/20/28) e totais com base 14 (18/22/27/34/42 kg)', () => {
    expect(
      BACKPACK_TIERS.map((tier) => ITEM_DEFS[tier.defId]?.equipment?.carryCapacityKg),
    ).toEqual([4, 8, 13, 20, 28]);
    expect(
      BACKPACK_TIERS.map((tier) =>
        computeCarryCapacityKg({ backpack: { defId: tier.defId } }),
      ),
    ).toEqual([18, 22, 27, 34, 42]);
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

  function stateWith(
    defId: string,
    kg: number,
    overrides: {
      readonly beltDefId?: string | null;
      readonly logistics?: boolean;
    } = {},
  ) {
    const baseLoadout = withBackpack(defId).loadout;
    const equipment = baseLoadout.equipment!;
    const belt =
      overrides.beltDefId === null
        ? null
        : overrides.beltDefId
          ? makeItem(`p5-belt-${overrides.beltDefId}`, overrides.beltDefId)
          : equipment.belt;
    return makeInventoryState({
      stash: fullStash,
      backpack: ingredients,
      // P5.5: 2 sucatas = 0,9 kg na mochila; beltWeightKg do painel = kg − 0,9.
      weight: { kg, maxKg: 48, ratio: kg / 48, band: 'light' },
      loadout: {
        ...baseLoadout,
        equipment: { ...equipment, belt },
      },
      ...(overrides.logistics
        ? {
            progression: {
              xp: 5950,
              level: 6,
              unspentPoints: 0,
              allocated: { logistics_capacity: 1 },
            } as InventoryUiState['progression'],
          }
        : {}),
    });
  }

  it('pochete (18 + cinto 2 = 20 ⇒ teto 24) recusa; expedição (14+28+2=44 ⇒ 52,8) libera', () => {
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

  it('cinto soma bônus no teto e logistics_capacity (+6 kg) libera o craft excedido', () => {
    // Pochete 18 + cinto T3 6 = 24 nominal (teto 28,8). Mochila(kg)-0,9 = 27,9
    // de cinto/equipado + saída 0,45 = 28,35 ≤ 28,8 ⇒ aceita.
    const withBeltT3 = stateWith('equip_backpack_pouch', 28.8, {
      beltDefId: 'equip_belt_t3',
    });
    const { rerender } = render(<CraftingPanel state={withBeltT3} />);
    const button = () =>
      screen.getByRole('button', {
        name: 'Fabricar Munição 9mm ×30',
      }) as HTMLButtonElement;
    expect(button().disabled).toBe(false);

    // Sem cinto: base 14 + pochete 4 = 18 nominal (teto 21,6) ⇒ peso excedido.
    rerender(<CraftingPanel state={stateWith('equip_backpack_pouch', 28.8, { beltDefId: null })} />);
    expect(button().disabled).toBe(true);
    expect(document.body.textContent).toContain('PESO EXCEDIDO');

    // Pochete + cinto básico (20 nominal, teto 24) com logistics (+6) = 26
    // nominal, teto 31,2: o mesmo peso 27,9 + 0,45 = 28,35 passa a caber.
    rerender(<CraftingPanel state={stateWith('equip_backpack_pouch', 27.9)} />);
    expect(button().disabled).toBe(true);
    rerender(
      <CraftingPanel state={stateWith('equip_backpack_pouch', 27.9, { logistics: true })} />,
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
