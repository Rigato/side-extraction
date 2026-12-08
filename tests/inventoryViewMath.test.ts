import { describe, expect, it } from 'vitest';
import type { GridItem, ItemDef } from '../src/shared/items';
import {
  DEFAULT_CELL_SIZE,
  cellToPx,
  clampItemCell,
  findGridItem,
  formatWeightKg,
  gridPixelSize,
  gridWeightKg,
  hitTestGrid,
  instanceWeightKg,
  isCellInside,
  itemBounds,
  itemFootprint,
  pointerToCell,
  resolveItemDef,
} from '../src/ui/inventory/inventoryViewMath';
import { FIXTURE_DEFS, makeGrid, makeInstance } from './fixtures/etapa2';

function gridItem(
  defId: string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return { instance: makeInstance(defId, quantity), x, y };
}

describe('inventoryViewMath — célula e pixel', () => {
  it('converte índice de célula em pixel com tamanho padrão e customizado', () => {
    expect(DEFAULT_CELL_SIZE).toBe(30);
    expect(cellToPx(0)).toBe(0);
    expect(cellToPx(3)).toBe(90);
    expect(cellToPx(3, 24)).toBe(72);
  });

  it('calcula o tamanho em pixels de uma grade', () => {
    expect(gridPixelSize({ width: 12, height: 8 })).toEqual({
      width: 360,
      height: 240,
    });
    expect(gridPixelSize({ width: 8, height: 6 }, 24)).toEqual({
      width: 192,
      height: 144,
    });
  });

  it('mapeia ponteiro local para a célula sob o cursor', () => {
    const grid = { width: 12, height: 8 };

    expect(pointerToCell(0, 0, grid)).toEqual({ x: 0, y: 0 });
    expect(pointerToCell(30, 60, grid)).toEqual({ x: 1, y: 2 });
    expect(pointerToCell(89.9, 0, grid)).toEqual({ x: 2, y: 0 });
    expect(pointerToCell(359, 239, grid)).toEqual({ x: 11, y: 7 });
  });

  it('retorna null fora da grade ou com entrada inválida', () => {
    const grid = { width: 12, height: 8 };

    expect(pointerToCell(360, 0, grid)).toBeNull();
    expect(pointerToCell(0, 240, grid)).toBeNull();
    expect(pointerToCell(-1, 0, grid)).toBeNull();
    expect(pointerToCell(Number.NaN, 0, grid)).toBeNull();
    expect(pointerToCell(10, Number.POSITIVE_INFINITY, grid)).toBeNull();
  });

  it('valida limites inteiros da célula', () => {
    expect(isCellInside(0, 0, 8, 6)).toBe(true);
    expect(isCellInside(7, 5, 8, 6)).toBe(true);
    expect(isCellInside(8, 5, 8, 6)).toBe(false);
    expect(isCellInside(7, 6, 8, 6)).toBe(false);
    expect(isCellInside(-1, 0, 8, 6)).toBe(false);
    expect(isCellInside(1.5, 0, 8, 6)).toBe(false);
  });

  it('calcula os bounds em pixels de um item', () => {
    expect(itemBounds(2, 1, { w: 3, h: 2 }, 30)).toEqual({
      left: 60,
      top: 30,
      width: 90,
      height: 60,
    });
  });
});

describe('inventoryViewMath — footprint e hit test', () => {
  it('usa a grade da definição e cai para 1×1 quando desconhecida', () => {
    expect(itemFootprint(FIXTURE_DEFS.fixture_rifle)).toEqual({ w: 3, h: 2 });
    expect(itemFootprint(null)).toEqual({ w: 1, h: 1 });
  });

  it('normaliza definições com grade inválida para no mínimo 1×1', () => {
    const malformed: ItemDef = {
      id: 'broken',
      name: 'Quebrado',
      category: 'loot',
      grid: { w: 0, h: -2 },
      weightKg: 0,
      stackMax: 1,
      value: 0,
    };

    expect(itemFootprint(malformed)).toEqual({ w: 1, h: 1 });
  });

  it('resolve a definição por id sem lançar para id ausente', () => {
    expect(resolveItemDef(FIXTURE_DEFS, 'fixture_rifle')?.name).toBe(
      'Rifle de teste',
    );
    expect(resolveItemDef(FIXTURE_DEFS, 'nao_existe')).toBeNull();
    expect(resolveItemDef(null, 'fixture_rifle')).toBeNull();
  });

  it('encontra item por instanceId na grade', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);

    expect(findGridItem(grid, rifle.instance.instanceId)).toBe(rifle);
    expect(findGridItem(grid, 'ausente')).toBeNull();
  });

  it('faz hit test no footprint inteiro e prioriza o último item', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const scrap = gridItem('fixture_scrap', 2, 1);
    const items = [rifle, scrap];

    expect(hitTestGrid(items, FIXTURE_DEFS, 0, 0)).toBe(rifle);
    expect(hitTestGrid(items, FIXTURE_DEFS, 2, 0)).toBe(rifle);
    expect(hitTestGrid(items, FIXTURE_DEFS, 2, 1)).toBe(scrap);
    expect(hitTestGrid(items, FIXTURE_DEFS, 4, 0)).toBeNull();
  });

  it('trata item de 1×2 e ignora células fora de qualquer footprint', () => {
    const medkit = gridItem('fixture_medkit', 1, 1);
    const items = [medkit];

    expect(hitTestGrid(items, FIXTURE_DEFS, 1, 2)).toBe(medkit);
    expect(hitTestGrid(items, FIXTURE_DEFS, 2, 1)).toBeNull();
    expect(hitTestGrid(items, FIXTURE_DEFS, 0, 0)).toBeNull();
  });

  it('prende o canto do item dentro dos limites da grade', () => {
    expect(clampItemCell(7, 6, 3, 2, 8, 6)).toEqual({ x: 5, y: 4 });
    expect(clampItemCell(-3, -1, 3, 2, 8, 6)).toEqual({ x: 0, y: 0 });
    expect(clampItemCell(2.9, 1.9, 1, 1, 8, 6)).toEqual({ x: 2, y: 1 });
    expect(clampItemCell(4, 4, 12, 8, 8, 6)).toEqual({ x: 0, y: 0 });
  });
});

describe('inventoryViewMath — peso e formatação', () => {
  it('soma peso por quantidade', () => {
    expect(
      instanceWeightKg(makeInstance('fixture_rifle'), FIXTURE_DEFS),
    ).toBeCloseTo(2.5);
    expect(
      instanceWeightKg(makeInstance('fixture_ammo', 30), FIXTURE_DEFS),
    ).toBeCloseTo(0.3);
  });

  it('inclui mods acoplados no peso da arma', () => {
    const weapon = makeInstance('fixture_rifle', 1, {
      mods: { optic: makeInstance('fixture_medkit') },
    });

    expect(instanceWeightKg(weapon, FIXTURE_DEFS)).toBeCloseTo(3.4);
  });

  it('soma todos os itens da grade', () => {
    const grid = makeGrid(8, 6, [
      gridItem('fixture_rifle', 0, 0),
      gridItem('fixture_ammo', 4, 0, 30),
      gridItem('fixture_scrap', 5, 0),
    ]);

    expect(gridWeightKg(grid, FIXTURE_DEFS)).toBeCloseTo(3.3);
  });

  it('trata peso zero, negativo e não finito na formatação', () => {
    expect(formatWeightKg(0.3)).toBe('0.30 KG');
    expect(formatWeightKg(4.2)).toBe('4.2 KG');
    expect(formatWeightKg(12)).toBe('12.0 KG');
    expect(formatWeightKg(0)).toBe('0.00 KG');
    expect(formatWeightKg(-2)).toBe('0.00 KG');
    expect(formatWeightKg(Number.NaN)).toBe('0.00 KG');
  });
});
