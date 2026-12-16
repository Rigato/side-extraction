import { describe, expect, it } from 'vitest';
import { ITEM_DEFS, MOD_SLOTS, type GridItem, type ItemDef } from '../src/shared/items';
import {
  DEFAULT_CELL_SIZE,
  activeLoadoutWeapon,
  allowedModSlotsForWeapon,
  attachedModCount,
  beltAcceptsInstance,
  beltStorageGrid,
  canPlaceFootprint,
  canPlaceInstance,
  canSwapItems,
  cellToPx,
  clampItemCell,
  compatibleSlots,
  containerLabel,
  equipmentSlotForDef,
  equipmentStripEntries,
  findEquippedSlotIndex,
  findFreePlacement,
  findGridItem,
  formatWeightKg,
  hasBackpackEquipped,
  hasBeltEquipped,
  hasBeltStorage,
  gridPixelSize,
  gridUsedCells,
  gridWeightKg,
  hitTestGrid,
  instanceWeightKg,
  isCellInside,
  responsiveCellSize,
  isModCompatible,
  isSameCell,
  itemBounds,
  itemFootprint,
  modSlotForDef,
  modSocketViews,
  modsVisibleForDef,
  moveTargetsFor,
  pixelOffsetToCell,
  planSwapMoves,
  pointerToCell,
  probeDrop,
  resolveEquipment,
  resolveItemDef,
  slotAcceptsMod,
  dragDistancePx,
  exceedsDragThreshold,
  weaponAllowsSlot,
} from '../src/ui/inventory/inventoryViewMath';
import { MOD_DEFS, WEAPON_DEFS } from '../src/shared/weapons';
import { FIXTURE_DEFS, makeGrid, makeInstance } from './fixtures/etapa2';
import {
  ARMOR_INSTANCE,
  BACKPACK_INSTANCE,
  BELT_INSTANCE,
  BELT_UI_STATE,
  LOADOUT_STATE_EQUIPPED,
} from './fixtures/etapa4';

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
    expect(DEFAULT_CELL_SIZE).toBe(40);
    expect(cellToPx(0)).toBe(0);
    expect(cellToPx(3)).toBe(120);
    expect(cellToPx(3, 24)).toBe(72);
  });

  it('escala a célula por viewport (44 / 38 / 34)', () => {
    expect(responsiveCellSize(1920, 1080)).toBe(44);
    expect(responsiveCellSize(1440, 900)).toBe(38);
    expect(responsiveCellSize(1280, 720)).toBe(34);
  });

  it('calcula o tamanho em pixels de uma grade', () => {
    expect(gridPixelSize({ width: 12, height: 8 })).toEqual({
      width: 480,
      height: 320,
    });
    expect(gridPixelSize({ width: 8, height: 6 }, 24)).toEqual({
      width: 192,
      height: 144,
    });
  });

  it('mapeia ponteiro local para a célula sob o cursor', () => {
    const grid = { width: 12, height: 8 };

    expect(pointerToCell(0, 0, grid)).toEqual({ x: 0, y: 0 });
    expect(pointerToCell(40, 80, grid)).toEqual({ x: 1, y: 2 });
    expect(pointerToCell(119.9, 0, grid)).toEqual({ x: 2, y: 0 });
    expect(pointerToCell(479, 319, grid)).toEqual({ x: 11, y: 7 });
  });

  it('retorna null fora da grade ou com entrada inválida', () => {
    const grid = { width: 12, height: 8 };

    expect(pointerToCell(480, 0, grid)).toBeNull();
    expect(pointerToCell(0, 320, grid)).toBeNull();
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

describe('inventoryViewMath — colocação e capacidade', () => {
  it('valida limites e sobreposição de um footprint', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);

    expect(
      canPlaceFootprint(grid, { w: 1, h: 1 }, 3, 0, FIXTURE_DEFS),
    ).toBe(true);
    expect(
      canPlaceFootprint(grid, { w: 1, h: 1 }, 2, 1, FIXTURE_DEFS),
    ).toBe(false);
    expect(
      canPlaceFootprint(grid, { w: 8, h: 1 }, 1, 0, FIXTURE_DEFS),
    ).toBe(false);
    expect(
      canPlaceFootprint(grid, { w: 1, h: 1 }, -1, 0, FIXTURE_DEFS),
    ).toBe(false);
    expect(
      canPlaceFootprint(grid, { w: 1, h: 1 }, 0, 0, FIXTURE_DEFS, [
        rifle.instance.instanceId,
      ]),
    ).toBe(true);
  });

  it('aceita footprint no limite exato da grade', () => {
    const grid = makeGrid(8, 6);

    expect(canPlaceFootprint(grid, { w: 3, h: 2 }, 5, 4, FIXTURE_DEFS)).toBe(
      true,
    );
    expect(canPlaceFootprint(grid, { w: 3, h: 2 }, 6, 4, FIXTURE_DEFS)).toBe(
      false,
    );
    expect(canPlaceFootprint(grid, { w: 3, h: 2 }, 5, 5, FIXTURE_DEFS)).toBe(
      false,
    );
  });

  it('canPlaceInstance resolve o footprint pela definição e ignora o próprio id', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);
    const unknown = makeInstance('def_desconhecida');

    expect(
      canPlaceInstance(
        grid,
        rifle.instance,
        FIXTURE_DEFS,
        0,
        0,
        rifle.instance.instanceId,
      ),
    ).toBe(true);
    expect(canPlaceInstance(grid, rifle.instance, FIXTURE_DEFS, 1, 1)).toBe(
      false,
    );
    expect(canPlaceInstance(grid, unknown, FIXTURE_DEFS, 7, 5)).toBe(true);
  });

  it('encontra a primeira célula livre, respeitando área evitada', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);

    expect(findFreePlacement(grid, { w: 1, h: 1 }, FIXTURE_DEFS)).toEqual({
      x: 3,
      y: 0,
    });
    expect(
      findFreePlacement(grid, { w: 1, h: 1 }, FIXTURE_DEFS, {
        avoidRect: { x: 3, y: 0, width: 1, height: 1 },
      }),
    ).toEqual({ x: 4, y: 0 });
    expect(
      findFreePlacement(grid, { w: 6, h: 2 }, FIXTURE_DEFS, {
        avoidRect: { x: 3, y: 0, width: 1, height: 1 },
      }),
    ).toEqual({ x: 0, y: 2 });
  });

  it('soma as células ocupadas pelo footprint dos itens', () => {
    const grid = makeGrid(8, 6, [
      gridItem('fixture_rifle', 0, 0),
      gridItem('fixture_medkit', 3, 0),
      gridItem('fixture_ammo', 4, 0, 30),
    ]);

    expect(gridUsedCells(grid, FIXTURE_DEFS)).toBe(9);
    expect(gridUsedCells(makeGrid(8, 6), FIXTURE_DEFS)).toBe(0);
  });

  it('compara células por coordenada', () => {
    expect(isSameCell({ x: 2, y: 3 }, { x: 2, y: 3 })).toBe(true);
    expect(isSameCell({ x: 2, y: 3 }, { x: 3, y: 2 })).toBe(false);
  });

  it('hitTestGrid ignora a instância indicada', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const scrap = gridItem('fixture_scrap', 2, 1);

    expect(
      hitTestGrid([rifle, scrap], FIXTURE_DEFS, 2, 1, rifle.instance.instanceId),
    ).toBe(scrap);
    expect(
      hitTestGrid([rifle], FIXTURE_DEFS, 0, 0, rifle.instance.instanceId),
    ).toBeNull();
  });
});

describe('inventoryViewMath — drag e swap', () => {
  it('converte o offset agarrado de px para células', () => {
    expect(pixelOffsetToCell(0, 0)).toEqual({ x: 0, y: 0 });
    expect(pixelOffsetToCell(29, 59)).toEqual({ x: 0, y: 1 });
    expect(pixelOffsetToCell(40, 80)).toEqual({ x: 1, y: 2 });
    expect(pixelOffsetToCell(-12, -1)).toEqual({ x: 0, y: 0 });
    expect(pixelOffsetToCell(Number.NaN, 15)).toEqual({ x: 0, y: 0 });
    expect(pixelOffsetToCell(48, 24, 24)).toEqual({ x: 2, y: 1 });
  });

  it('só considera arraste depois do limiar de distância', () => {
    expect(dragDistancePx(10, 10, 13, 14)).toBe(5);
    expect(exceedsDragThreshold(10, 10, 13, 14)).toBe(true);
    expect(exceedsDragThreshold(10, 10, 12, 13)).toBe(false);
    expect(exceedsDragThreshold(0, 0, 0, 0)).toBe(false);
    expect(exceedsDragThreshold(0, 0, 6, 8, 10)).toBe(true);
    expect(exceedsDragThreshold(0, 0, 6, 8, 11)).toBe(false);
    expect(exceedsDragThreshold(0, 0, 6, 8, 9)).toBe(true);
  });

  it('resolve queda em célula vazia com clamping de limites', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 7, y: 5 },
        grabOffset: { x: 0, y: 0 },
      }),
    ).toMatchObject({ kind: 'move', cell: { x: 5, y: 4 } });

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 5, y: 3 },
        grabOffset: { x: 1, y: 1 },
      }),
    ).toMatchObject({ kind: 'move', cell: { x: 4, y: 2 } });
  });

  it('rejeita queda cujo footprint encosta em outro item', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const scrap = gridItem('fixture_scrap', 4, 2);
    const grid = makeGrid(8, 6, [rifle, scrap]);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 5, y: 3 },
        grabOffset: { x: 1, y: 1 },
      }).kind,
    ).toBe('invalid');
  });

  it('oferece swap quando a célula ocupada comporta os dois footprints', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const medkit = gridItem('fixture_medkit', 4, 0);
    const grid = makeGrid(8, 6, [rifle, medkit]);

    expect(
      canSwapItems(
        grid,
        rifle.instance.instanceId,
        grid,
        medkit.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(true);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 4, y: 0 },
        grabOffset: { x: 0, y: 0 },
      }),
    ).toMatchObject({
      kind: 'swap',
      cell: { x: 4, y: 0 },
      targetInstanceId: medkit.instance.instanceId,
    });
  });

  it('rejeita swap que não cabe nos limites', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const medkit = gridItem('fixture_medkit', 7, 4);
    const grid = makeGrid(8, 6, [rifle, medkit]);

    expect(
      canSwapItems(
        grid,
        rifle.instance.instanceId,
        grid,
        medkit.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(false);
    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 7, y: 4 },
        grabOffset: { x: 0, y: 0 },
      }).kind,
    ).toBe('invalid');
  });

  it('planeja swap entre grades diferentes', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const medkit = gridItem('fixture_medkit', 4, 0);
    const stash = makeGrid(8, 6, [rifle]);
    const backpack = makeGrid(8, 6, [medkit]);

    expect(
      probeDrop({
        sourceGrid: stash,
        targetGrid: backpack,
        defs: FIXTURE_DEFS,
        instance: rifle.instance,
        pointerCell: { x: 4, y: 0 },
        grabOffset: { x: 0, y: 0 },
      }),
    ).toMatchObject({
      kind: 'swap',
      cell: { x: 4, y: 0 },
      targetInstanceId: medkit.instance.instanceId,
    });

    const plan = planSwapMoves(
      stash,
      rifle.instance.instanceId,
      backpack,
      medkit.instance.instanceId,
      FIXTURE_DEFS,
    );

    expect(plan?.staged).toBe(true);
    expect(plan?.moves).toEqual([
      {
        instanceId: rifle.instance.instanceId,
        from: 'source',
        to: 'target',
        cell: { x: 0, y: 0 },
      },
      {
        instanceId: medkit.instance.instanceId,
        from: 'target',
        to: 'source',
        cell: { x: 0, y: 0 },
      },
      {
        instanceId: rifle.instance.instanceId,
        from: 'target',
        to: 'target',
        cell: { x: 4, y: 0 },
      },
    ]);
  });

  it('permite swap entre grades mesmo com coordenadas iguais', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const medkit = gridItem('fixture_medkit', 0, 0);
    const stash = makeGrid(8, 6, [rifle]);
    const backpack = makeGrid(8, 6, [medkit]);

    expect(
      canSwapItems(
        stash,
        rifle.instance.instanceId,
        backpack,
        medkit.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(true);
  });

  it('rejeita swap bloqueado por um terceiro item', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const scrap = gridItem('fixture_scrap', 4, 0);
    const blocker = gridItem('fixture_scrap', 6, 0);
    const grid = makeGrid(8, 6, [rifle, scrap, blocker]);

    expect(
      canSwapItems(
        grid,
        rifle.instance.instanceId,
        grid,
        scrap.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(false);

    const withoutBlocker = makeGrid(8, 6, [rifle, scrap]);
    expect(
      canSwapItems(
        withoutBlocker,
        rifle.instance.instanceId,
        withoutBlocker,
        scrap.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(true);
  });

  it('não troca item com ele mesmo nem ids ausentes', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const grid = makeGrid(8, 6, [rifle]);

    expect(
      canSwapItems(
        grid,
        rifle.instance.instanceId,
        grid,
        rifle.instance.instanceId,
        FIXTURE_DEFS,
      ),
    ).toBe(false);
    expect(
      canSwapItems(grid, rifle.instance.instanceId, grid, 'ausente', FIXTURE_DEFS),
    ).toBe(false);
  });

  it('planeja swap em três movimentos quando há célula de passagem', () => {
    const rifle = gridItem('fixture_rifle', 0, 0);
    const scrap = gridItem('fixture_scrap', 4, 0);
    const grid = makeGrid(8, 6, [rifle, scrap]);
    const plan = planSwapMoves(
      grid,
      rifle.instance.instanceId,
      grid,
      scrap.instance.instanceId,
      FIXTURE_DEFS,
    );

    expect(plan?.staged).toBe(true);
    expect(plan?.moves).toEqual([
      {
        instanceId: rifle.instance.instanceId,
        from: 'source',
        to: 'target',
        cell: { x: 5, y: 0 },
      },
      {
        instanceId: scrap.instance.instanceId,
        from: 'target',
        to: 'source',
        cell: { x: 0, y: 0 },
      },
      {
        instanceId: rifle.instance.instanceId,
        from: 'target',
        to: 'target',
        cell: { x: 4, y: 0 },
      },
    ]);
  });

  it('cai para o movimento direto quando a grade não tem passagem', () => {
    const first = gridItem('fixture_scrap', 0, 0);
    const second = gridItem('fixture_scrap', 1, 0);
    const bottomLeft = gridItem('fixture_scrap', 0, 1);
    const bottomRight = gridItem('fixture_scrap', 1, 1);
    const grid = makeGrid(2, 2, [first, second, bottomLeft, bottomRight]);
    const plan = planSwapMoves(
      grid,
      first.instance.instanceId,
      grid,
      second.instance.instanceId,
      FIXTURE_DEFS,
    );

    expect(plan?.staged).toBe(false);
    expect(plan?.moves).toEqual([
      {
        instanceId: first.instance.instanceId,
        from: 'source',
        to: 'target',
        cell: { x: 1, y: 0 },
      },
    ]);
  });

  it('não planeja swap espacialmente impossível', () => {
    expect(
      planSwapMoves(
        makeGrid(8, 6),
        'ausente-a',
        makeGrid(8, 6),
        'ausente-b',
        FIXTURE_DEFS,
      ),
    ).toBeNull();
  });
});

describe('inventoryViewMath — loadout de duas armas', () => {
  it('prefere weapons[activeIndex] e usa weapon como espelho defensivo', () => {
    const first = makeInstance('fixture_rifle');
    const second = makeInstance('fixture_rifle');

    expect(
      activeLoadoutWeapon({
        weapon: first,
        weapons: [first, second],
        activeIndex: 1,
      }),
    ).toBe(second);
    expect(
      activeLoadoutWeapon({
        weapon: first,
        weapons: [null, null],
        activeIndex: 0,
      }),
    ).toBe(first);
  });

  it('localiza o slot equipado pelo instanceId', () => {
    const first = makeInstance('fixture_rifle');
    const second = makeInstance('fixture_rifle');
    const loadout = {
      weapon: first,
      weapons: [first, second] as const,
      activeIndex: 0 as const,
    };

    expect(findEquippedSlotIndex(loadout, first.instanceId)).toBe(0);
    expect(findEquippedSlotIndex(loadout, second.instanceId)).toBe(1);
    expect(findEquippedSlotIndex(loadout, 'ausente')).toBeNull();
  });

  it('conta mods acoplados para o resumo do card', () => {
    expect(attachedModCount(null)).toBe(0);
    expect(attachedModCount(makeInstance('fixture_rifle'))).toBe(0);

    const weapon = makeInstance('fixture_rifle', 1, {
      mods: {
        optic: makeInstance('fixture_scrap'),
        magazine: makeInstance('fixture_scrap'),
      },
    });

    expect(attachedModCount(weapon)).toBe(2);
  });
});

describe('inventoryViewMath — mods e slots compatíveis', () => {
  it('descobre o slot declarado em MOD_DEFS', () => {
    expect(MOD_DEFS.mod_suppressor.slot).toBe('muzzle');
    expect(modSlotForDef('mod_suppressor')).toBe('muzzle');
    expect(modSlotForDef('mod_compensator')).toBe('muzzle');
    expect(modSlotForDef('mod_optic')).toBe('optic');
    expect(modSlotForDef('mod_foregrip')).toBe('underbarrel');
    expect(modSlotForDef('mod_extended_mag')).toBe('magazine');
  });

  it('devolve null para id ausente, não-mod ou lookup vazio', () => {
    expect(modSlotForDef('fixture_rifle')).toBeNull();
    expect(modSlotForDef('')).toBeNull();
    expect(modSlotForDef(null)).toBeNull();
    expect(modSlotForDef(undefined, {})).toBeNull();
    expect(modSlotForDef('mod_optic', {})).toBeNull();
  });

  it('aceita lookup customizado de mods', () => {
    const custom = { mod_custom: { slot: 'magazine' as const } };

    expect(modSlotForDef('mod_custom', custom)).toBe('magazine');
    expect(slotAcceptsMod('magazine', 'mod_custom', custom)).toBe(true);
    expect(slotAcceptsMod('optic', 'mod_custom', custom)).toBe(false);
  });

  it('lista o slot compatível apenas quando há arma ativa', () => {
    const weapon = makeInstance('fixture_rifle');

    expect(compatibleSlots(weapon, 'mod_optic')).toEqual(['optic']);
    expect(compatibleSlots(null, 'mod_optic')).toEqual([]);
    expect(compatibleSlots(weapon, 'fixture_rifle')).toEqual([]);
    expect(compatibleSlots(weapon, 'mod_desconhecido')).toEqual([]);
  });

  it('responde isModCompatible e slotAcceptsMod de forma coerente', () => {
    const weapon = makeInstance('fixture_rifle');

    expect(isModCompatible(weapon, 'mod_foregrip')).toBe(true);
    expect(isModCompatible(null, 'mod_foregrip')).toBe(false);
    expect(isModCompatible(weapon, 'mod_desconhecido')).toBe(false);

    expect(slotAcceptsMod('underbarrel', 'mod_foregrip')).toBe(true);
    expect(slotAcceptsMod('muzzle', 'mod_foregrip')).toBe(false);
    expect(slotAcceptsMod('muzzle', null)).toBe(false);
  });
});

describe('inventoryViewMath — faixa de equipamento (E2)', () => {
  const bareLoadout = {
    weapon: null,
    weapons: [null, null] as [null, null],
    activeIndex: 0 as const,
  };

  it('ordena ARMA 1 · ARMA 2 · ARMADURA · CAPACETE · CINTO · MOCHILA', () => {
    const entries = equipmentStripEntries(bareLoadout);

    expect(entries.map((entry) => entry.id)).toEqual([
      'weapon-1',
      'weapon-2',
      'armor',
      'helmet',
      'belt',
      'backpack',
    ]);
    expect(entries.map((entry) => entry.label)).toEqual([
      'ARMA 1',
      'ARMA 2',
      'ARMADURA',
      'CAPACETE',
      'CINTO',
      'MOCHILA',
    ]);
    expect(entries.every((entry) => entry.item === null)).toBe(true);
    expect(entries.map((entry) => entry.kind)).toEqual([
      'weapon',
      'weapon',
      'wearable',
      'wearable',
      'wearable',
      'wearable',
    ]);
  });

  it('marca o slot ativo e preenche arma + equipamento do loadout', () => {
    const entries = equipmentStripEntries(LOADOUT_STATE_EQUIPPED);

    expect(entries[0]?.active).toBe(true);
    expect(entries[1]?.active).toBe(false);
    expect(entries[0]?.item?.instanceId).toBe('fixture-loadout-smg');
    expect(entries[1]?.item).toBeNull();
    expect(entries[2]?.item).toBe(ARMOR_INSTANCE);
    expect(entries[3]?.item).toBeNull();
    expect(entries[4]?.item).toBe(BELT_INSTANCE);
    expect(entries[5]?.item).toBe(BACKPACK_INSTANCE);
    expect(entries[2]?.slot).toBe('armor');
    expect(entries[3]?.slot).toBe('helmet');
    expect(entries[0]?.weaponIndex).toBe(0);
  });

  it('lê equipamento ausente como vazio (default documentado)', () => {
    expect(resolveEquipment(bareLoadout)).toEqual({
      armor: null,
      helmet: null,
      belt: null,
      backpack: null,
    });
    expect(hasBackpackEquipped(bareLoadout)).toBe(false);
    expect(hasBeltEquipped(bareLoadout)).toBe(false);
    expect(equipmentStripEntries(null)).toHaveLength(6);
    expect(equipmentStripEntries(null).every((entry) => entry.item === null)).toBe(
      true,
    );
  });

  it('usa o espelho weapon para o slot ativo quando weapons está vazio', () => {
    const mirror = makeInstance('fixture_rifle');
    const entries = equipmentStripEntries({
      weapon: mirror,
      weapons: [null, null],
      activeIndex: 1,
      equipment: undefined,
    });

    expect(entries[0]?.item).toBeNull();
    expect(entries[1]?.item).toBe(mirror);
    expect(entries[1]?.active).toBe(true);
  });
});

describe('inventoryViewMath — armazenamento do cinto (E3)', () => {
  it('devolve a grade publicada e reconhece o cinto equipado', () => {
    const state = { belt: BELT_UI_STATE };

    expect(beltStorageGrid(state)).toBe(BELT_UI_STATE.grid);
    expect(hasBeltStorage(state)).toBe(true);
    expect(hasBeltEquipped(LOADOUT_STATE_EQUIPPED)).toBe(true);
  });

  it('trata cinto ausente, null e grade degenerada como sem armazenamento', () => {
    expect(beltStorageGrid({})).toBeNull();
    expect(beltStorageGrid({ belt: null })).toBeNull();
    expect(beltStorageGrid(null)).toBeNull();
    expect(hasBeltStorage({ belt: null })).toBe(false);

    const degenerate = { belt: { grid: makeGrid(0, 1), slots: 0 } };
    expect(beltStorageGrid(degenerate)).toBeNull();
    expect(hasBeltStorage(degenerate)).toBe(false);
  });

  it('mantém cinto equipado e publicação independentes (contrato tolerante)', () => {
    // Equipado mas sem grade publicada (snapshot pré-WP1): nada para desenhar.
    expect(hasBeltEquipped(LOADOUT_STATE_EQUIPPED)).toBe(true);
    expect(hasBeltStorage({})).toBe(false);
  });
});

describe('inventoryViewMath — regras do cinto e mods contextuais (E2/E3)', () => {
  it('aceita somente itens 1×1 no cinto', () => {
    expect(beltAcceptsInstance(makeInstance('fixture_scrap'), FIXTURE_DEFS)).toBe(
      true,
    );
    expect(
      beltAcceptsInstance(makeInstance('fixture_medkit'), FIXTURE_DEFS),
    ).toBe(false);
    expect(beltAcceptsInstance(makeInstance('fixture_rifle'), FIXTURE_DEFS)).toBe(
      false,
    );
    expect(beltAcceptsInstance(ARMOR_INSTANCE, ITEM_DEFS)).toBe(false);
    expect(beltAcceptsInstance(BELT_INSTANCE, ITEM_DEFS)).toBe(false);
    // Sem definição a UI assume footprint 1×1 (fallback do `itemFootprint`);
    // o backend valida de novo com a tabela canônica.
    expect(beltAcceptsInstance(makeInstance('def_desconhecida'), FIXTURE_DEFS)).toBe(
      true,
    );
  });

  it('mostra mods apenas para arma (equipada ou em grade)', () => {
    expect(modsVisibleForDef(FIXTURE_DEFS.fixture_rifle ?? null)).toBe(true);
    expect(modsVisibleForDef(ITEM_DEFS.weapon_pistol)).toBe(true);
    expect(modsVisibleForDef(ITEM_DEFS.mod_optic)).toBe(false);
    expect(modsVisibleForDef(ITEM_DEFS.ammo_9mm)).toBe(false);
    expect(modsVisibleForDef(ITEM_DEFS.loot_scrap)).toBe(false);
    expect(modsVisibleForDef(ITEM_DEFS.equip_body_armor_basic)).toBe(false);
    expect(modsVisibleForDef(null)).toBe(false);
    expect(modsVisibleForDef(undefined)).toBe(false);
  });

  it('descobre o slot vestível declarado pela definição', () => {
    expect(equipmentSlotForDef(ITEM_DEFS.equip_body_armor_basic)).toBe('armor');
    expect(equipmentSlotForDef(ITEM_DEFS.equip_helmet_tactical)).toBe('helmet');
    expect(equipmentSlotForDef(ITEM_DEFS.equip_gas_mask)).toBe('helmet');
    expect(equipmentSlotForDef(ITEM_DEFS.equip_belt_basic)).toBe('belt');
    expect(equipmentSlotForDef(ITEM_DEFS.equip_backpack_basic)).toBe('backpack');
    expect(equipmentSlotForDef(ITEM_DEFS.weapon_pistol)).toBeNull();
    expect(equipmentSlotForDef(ITEM_DEFS.loot_scrap)).toBeNull();
    expect(equipmentSlotForDef(null)).toBeNull();
  });
});

describe('inventoryViewMath — destinos de mover e rótulos (E2)', () => {
  it('monta destinos contextuais por container', () => {
    expect(
      moveTargetsFor('backpack', { beltAvailable: true, stashAvailable: true }),
    ).toEqual(['belt', 'stash']);
    expect(
      moveTargetsFor('backpack', { beltAvailable: false, stashAvailable: false }),
    ).toEqual([]);
    expect(
      moveTargetsFor('belt', { beltAvailable: true, stashAvailable: true }),
    ).toEqual(['backpack', 'stash']);
    expect(
      moveTargetsFor('stash', { beltAvailable: true, stashAvailable: true }),
    ).toEqual(['backpack', 'belt']);
    expect(moveTargetsFor('stash', { stashAvailable: true })).toEqual([
      'backpack',
    ]);
  });

  it('rotula os containers de armazenamento', () => {
    expect(containerLabel('stash')).toBe('STASH');
    expect(containerLabel('backpack')).toBe('MOCHILA');
    expect(containerLabel('belt')).toBe('CINTO');
  });
});

describe('inventoryViewMath — probeDrop com a regra 1×1 do cinto', () => {
  it('rejeita item 2×1+ mesmo com o cinto vazio', () => {
    const belt = makeGrid(3, 1);
    const medkit = makeInstance('fixture_medkit');
    const result = probeDrop({
      sourceGrid: makeGrid(8, 6, [{ instance: medkit, x: 0, y: 0 }]),
      targetGrid: belt,
      defs: FIXTURE_DEFS,
      instance: medkit,
      pointerCell: { x: 0, y: 0 },
      grabOffset: { x: 0, y: 0 },
      unitFootprintOnly: true,
    });

    expect(result.kind).toBe('invalid');
    expect(result.footprint).toEqual({ w: 1, h: 2 });
  });

  it('aceita mover e trocar itens 1×1 entre mochila e cinto', () => {
    const belt = makeGrid(3, 1);
    const scrap = makeInstance('fixture_scrap');
    const move = probeDrop({
      sourceGrid: makeGrid(8, 6, [{ instance: scrap, x: 0, y: 0 }]),
      targetGrid: belt,
      defs: FIXTURE_DEFS,
      instance: scrap,
      pointerCell: { x: 2, y: 0 },
      grabOffset: { x: 0, y: 0 },
      unitFootprintOnly: true,
    });

    expect(move).toMatchObject({ kind: 'move', cell: { x: 2, y: 0 } });

    const occupant = makeInstance('fixture_scrap');
    const occupied = makeGrid(3, 1, [{ instance: occupant, x: 1, y: 0 }]);
    const sourceBelt = makeGrid(3, 1, [{ instance: scrap, x: 0, y: 0 }]);
    const swap = probeDrop({
      sourceGrid: sourceBelt,
      targetGrid: occupied,
      defs: FIXTURE_DEFS,
      instance: scrap,
      pointerCell: { x: 1, y: 0 },
      grabOffset: { x: 0, y: 0 },
      unitFootprintOnly: true,
    });

    expect(swap.kind).toBe('swap');
    expect(swap.targetInstanceId).toBe(occupant.instanceId);
  });
});

describe('inventoryViewMath — sockets de mod da arma (v0.3.2)', () => {
  function rifleWithOptic() {
    return makeInstance('fixture_rifle', 1, {
      mods: { optic: makeInstance('mod_optic') },
    });
  }

  it('lista os cinco sockets na ordem canônica', () => {
    const views = modSocketViews({ weapon: makeInstance('fixture_rifle') });

    expect(views.map((view) => view.slot)).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'magazine',
      'stock',
    ]);
    expect(views.map((view) => view.label)).toEqual([
      'MUZZLE',
      'OPTIC',
      'UNDERBARREL',
      'MAGAZINE',
      'CORONHA',
    ]);
    expect(views.map((view) => view.action)).toEqual([
      'attach',
      'attach',
      'attach',
      'attach',
      'attach',
    ]);
  });

  it('oferece DESACOPLAR no socket ocupado e bloqueia vazios sem mod em mãos', () => {
    const views = modSocketViews({ weapon: rifleWithOptic(), modInHands: null });
    const optic = views.find((view) => view.slot === 'optic');
    const muzzle = views.find((view) => view.slot === 'muzzle');

    expect(optic?.action).toBe('detach');
    expect(optic?.enabled).toBe(true);
    expect(optic?.mod?.defId).toBe('mod_optic');
    expect(optic?.reason).toBe('REMOVER OPTIC');
    expect(muzzle?.action).toBe('attach');
    expect(muzzle?.enabled).toBe(false);
    expect(muzzle?.reason).toBe('SELECIONE UM MOD NA MOCHILA');
  });

  it('habilita ACOPLAR no slot do mod em mãos e mantém o resto bloqueado', () => {
    const suppressor = makeInstance('mod_suppressor');
    const views = modSocketViews({
      weapon: rifleWithOptic(),
      modInHands: suppressor,
    });
    const muzzle = views.find((view) => view.slot === 'muzzle');
    const under = views.find((view) => view.slot === 'underbarrel');
    const optic = views.find((view) => view.slot === 'optic');

    expect(muzzle?.compatible).toBe(true);
    expect(muzzle?.enabled).toBe(true);
    expect(muzzle?.reason).toBe('ACOPLAR MUZZLE');
    expect(under?.compatible).toBe(false);
    expect(under?.enabled).toBe(false);
    expect(under?.reason).toBe('INCOMPATÍVEL COM O MOD EM MÃOS');
    // Socket ocupado continua desacoplável mesmo com outro mod em mãos.
    expect(optic?.action).toBe('detach');
    expect(optic?.enabled).toBe(true);
  });

  it('bloqueia sockets quando a arma não é a ativa (backend só altera a ativa)', () => {
    const views = modSocketViews({
      weapon: rifleWithOptic(),
      weaponIsActive: false,
      modInHands: makeInstance('mod_suppressor'),
    });

    expect(views.every((view) => !view.enabled)).toBe(true);
    expect(views.find((view) => view.slot === 'optic')?.reason).toBe(
      'SÓ A ARMA ATIVA DESACOPLA',
    );
    expect(views.find((view) => view.slot === 'muzzle')?.reason).toBe(
      'SÓ A ARMA ATIVA RECEBE MODS',
    );
  });

  it('bloqueia tudo sem arma e explica o motivo', () => {
    const views = modSocketViews({
      weapon: null,
      modInHands: makeInstance('mod_optic'),
    });

    expect(views.every((view) => !view.enabled)).toBe(true);
    expect(views.every((view) => view.reason === 'SEM ARMA')).toBe(true);
    expect(views.every((view) => view.mod === null)).toBe(true);
  });

  it('aceita lookup de mods customizado e bloqueia mod sem slot conhecido', () => {
    const custom = modSocketViews({
      weapon: makeInstance('fixture_rifle'),
      modInHands: makeInstance('mod_custom'),
      mods: { mod_custom: { slot: 'magazine' } },
    });

    expect(custom.find((view) => view.slot === 'magazine')?.enabled).toBe(true);
    expect(
      custom
        .filter((view) => view.slot !== 'magazine')
        .every((view) => !view.enabled),
    ).toBe(true);

    const unknown = modSocketViews({
      weapon: makeInstance('fixture_rifle'),
      modInHands: makeInstance('mod_nao_existe'),
    });

    expect(unknown.every((view) => !view.enabled)).toBe(true);
    expect(unknown[0]?.reason).toBe('INCOMPATÍVEL COM O MOD EM MÃOS');
  });
});

describe('inventoryViewMath — slots de mod compatíveis por arma (P5.2 #4)', () => {
  const expectedAllowed = {
    weapon_pistol: ['muzzle', 'optic', 'magazine'],
    weapon_smg: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_shotgun: ['muzzle', 'optic', 'underbarrel', 'stock'],
    weapon_carbine: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_rifle: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_sniper: ['muzzle', 'optic', 'magazine', 'stock'],
    weapon_grenade_launcher: ['optic', 'stock'],
  } as const;

  it('allowedModSlotsForWeapon/weaponAllowsSlot respeitam o contrato por arma', () => {
    for (const [defId, expected] of Object.entries(expectedAllowed)) {
      const weapon = makeInstance(defId);
      expect(allowedModSlotsForWeapon(weapon)).toEqual(expected);
      expect(WEAPON_DEFS[defId as keyof typeof WEAPON_DEFS].allowedModSlots).toEqual(
        expected,
      );
      for (const slot of MOD_SLOTS) {
        expect(weaponAllowsSlot(weapon, slot)).toBe(
          (expected as readonly string[]).includes(slot),
        );
      }
    }
  });

  it('mantém fallback histórico sem arma (nenhum slot) e para fixture/def desconhecida (todos)', () => {
    expect(allowedModSlotsForWeapon(null)).toEqual([]);
    expect(allowedModSlotsForWeapon(undefined)).toEqual([]);
    expect(weaponAllowsSlot(null, 'muzzle')).toBe(false);
    expect(allowedModSlotsForWeapon(makeInstance('fixture_rifle'))).toEqual(MOD_SLOTS);
    expect(weaponAllowsSlot(makeInstance('fixture_rifle'), 'stock')).toBe(true);
    expect(allowedModSlotsForWeapon(makeInstance('def_desconhecida'))).toEqual(MOD_SLOTS);
  });

  it('compatibleSlots/isModCompatible rejeitam slots não suportados por cada arma', () => {
    const pistol = makeInstance('weapon_pistol');
    expect(compatibleSlots(pistol, 'mod_suppressor')).toEqual(['muzzle']);
    expect(compatibleSlots(pistol, 'mod_compensator')).toEqual(['muzzle']);
    expect(compatibleSlots(pistol, 'mod_optic')).toEqual(['optic']);
    expect(compatibleSlots(pistol, 'mod_extended_mag')).toEqual(['magazine']);
    expect(compatibleSlots(pistol, 'mod_foregrip')).toEqual([]);
    expect(compatibleSlots(pistol, 'mod_stock_light')).toEqual([]);
    expect(compatibleSlots(pistol, 'mod_stock_heavy')).toEqual([]);
    expect(isModCompatible(pistol, 'mod_suppressor')).toBe(true);
    expect(isModCompatible(pistol, 'mod_foregrip')).toBe(false);
    expect(isModCompatible(pistol, 'mod_stock_light')).toBe(false);

    const shotgun = makeInstance('weapon_shotgun');
    expect(compatibleSlots(shotgun, 'mod_extended_mag')).toEqual([]);
    expect(isModCompatible(shotgun, 'mod_extended_mag')).toBe(false);
    expect(isModCompatible(shotgun, 'mod_foregrip')).toBe(true);
    expect(isModCompatible(shotgun, 'mod_stock_heavy')).toBe(true);
    expect(isModCompatible(shotgun, 'mod_suppressor')).toBe(true);
    expect(isModCompatible(shotgun, 'mod_optic')).toBe(true);

    const sniper = makeInstance('weapon_sniper');
    expect(compatibleSlots(sniper, 'mod_foregrip')).toEqual([]);
    expect(isModCompatible(sniper, 'mod_foregrip')).toBe(false);
    expect(isModCompatible(sniper, 'mod_stock_light')).toBe(true);
    expect(isModCompatible(sniper, 'mod_extended_mag')).toBe(true);
    expect(isModCompatible(sniper, 'mod_suppressor')).toBe(true);

    const launcher = makeInstance('weapon_grenade_launcher');
    expect(compatibleSlots(launcher, 'mod_optic')).toEqual(['optic']);
    expect(compatibleSlots(launcher, 'mod_stock_heavy')).toEqual(['stock']);
    expect(compatibleSlots(launcher, 'mod_suppressor')).toEqual([]);
    expect(compatibleSlots(launcher, 'mod_foregrip')).toEqual([]);
    expect(compatibleSlots(launcher, 'mod_extended_mag')).toEqual([]);
    expect(isModCompatible(launcher, 'mod_optic')).toBe(true);
    expect(isModCompatible(launcher, 'mod_stock_heavy')).toBe(true);
    expect(isModCompatible(launcher, 'mod_suppressor')).toBe(false);
    expect(isModCompatible(launcher, 'mod_foregrip')).toBe(false);
    expect(isModCompatible(launcher, 'mod_extended_mag')).toBe(false);

    const smg = makeInstance('weapon_smg');
    for (const defId of [
      'mod_suppressor',
      'mod_optic',
      'mod_foregrip',
      'mod_extended_mag',
      'mod_stock_light',
    ]) {
      expect(isModCompatible(smg, defId)).toBe(true);
    }
  });

  it('slotAcceptsMod aceita o 4º argumento de arma sem quebrar o contrato histórico', () => {
    expect(slotAcceptsMod('stock', 'mod_stock_light', undefined, makeInstance('weapon_pistol'))).toBe(false);
    expect(slotAcceptsMod('stock', 'mod_stock_light', undefined, makeInstance('weapon_smg'))).toBe(true);
    expect(slotAcceptsMod('underbarrel', 'mod_foregrip', undefined, makeInstance('weapon_sniper'))).toBe(false);
    expect(slotAcceptsMod('magazine', 'mod_extended_mag', undefined, makeInstance('weapon_shotgun'))).toBe(false);
    expect(slotAcceptsMod('optic', 'mod_optic', undefined, makeInstance('weapon_grenade_launcher'))).toBe(true);
    expect(slotAcceptsMod('muzzle', 'mod_suppressor', undefined, makeInstance('weapon_grenade_launcher'))).toBe(false);
    // Sem o 4º argumento preserva o contrato histórico (só valida o tipo do mod).
    expect(slotAcceptsMod('stock', 'mod_stock_light')).toBe(true);
    expect(slotAcceptsMod('underbarrel', 'mod_foregrip')).toBe(true);
    expect(slotAcceptsMod('underbarrel', 'mod_optic')).toBe(false);
  });

  it('modSocketViews marca slots não suportados como N/A desabilitados mantendo 5 sockets', () => {
    for (const [defId, expected] of Object.entries(expectedAllowed)) {
      const views = modSocketViews({ weapon: makeInstance(defId) });
      expect(views.map((view) => view.slot)).toEqual([
        'muzzle',
        'optic',
        'underbarrel',
        'magazine',
        'stock',
      ]);
      for (const view of views) {
        const supported = (expected as readonly string[]).includes(view.slot);
        expect(view.supported).toBe(supported);
        if (supported) {
          expect(view.action).toBe('attach');
          expect(view.enabled).toBe(false);
          expect(view.reason).toBe('SELECIONE UM MOD NA MOCHILA');
        } else {
          expect(view.action).toBe('N/A');
          expect(view.enabled).toBe(false);
          expect(view.compatible).toBe(false);
          expect(view.reason).toBe('SLOT NÃO SUPORTADO POR ESTA ARMA');
        }
      }
    }
  });

  it('mod em mãos não transforma slot não suportado em attach; slots suportados continuam attach', () => {
    const pistol = makeInstance('weapon_pistol');

    const withStock = modSocketViews({
      weapon: pistol,
      modInHands: makeInstance('mod_stock_light'),
    });
    const pistolStock = withStock.find((view) => view.slot === 'stock');
    expect(pistolStock).toMatchObject({
      supported: false,
      compatible: false,
      action: 'N/A',
      enabled: false,
      reason: 'SLOT NÃO SUPORTADO POR ESTA ARMA',
    });
    expect(withStock.every((view) => !view.enabled)).toBe(true);

    const withOptic = modSocketViews({
      weapon: pistol,
      modInHands: makeInstance('mod_optic'),
    });
    expect(withOptic.find((view) => view.slot === 'optic')).toMatchObject({
      supported: true,
      compatible: true,
      action: 'attach',
      enabled: true,
      reason: 'ACOPLAR OPTIC',
    });
    expect(withOptic.find((view) => view.slot === 'underbarrel')?.action).toBe('N/A');
    expect(withOptic.find((view) => view.slot === 'stock')?.action).toBe('N/A');

    const shotgunWithMag = modSocketViews({
      weapon: makeInstance('weapon_shotgun'),
      modInHands: makeInstance('mod_extended_mag'),
    });
    expect(shotgunWithMag.find((view) => view.slot === 'magazine')).toMatchObject({
      supported: false,
      compatible: false,
      action: 'N/A',
      enabled: false,
    });
    expect(shotgunWithMag.every((view) => !view.enabled)).toBe(true);

    const shotgunWithGrip = modSocketViews({
      weapon: makeInstance('weapon_shotgun'),
      modInHands: makeInstance('mod_foregrip'),
    });
    expect(shotgunWithGrip.find((view) => view.slot === 'underbarrel')).toMatchObject({
      supported: true,
      compatible: true,
      action: 'attach',
      enabled: true,
    });

    const sniperWithGrip = modSocketViews({
      weapon: makeInstance('weapon_sniper'),
      modInHands: makeInstance('mod_foregrip'),
    });
    expect(sniperWithGrip.find((view) => view.slot === 'underbarrel')).toMatchObject({
      supported: false,
      action: 'N/A',
      enabled: false,
    });

    const launcherWithGrip = modSocketViews({
      weapon: makeInstance('weapon_grenade_launcher'),
      modInHands: makeInstance('mod_foregrip'),
    });
    expect(launcherWithGrip.find((view) => view.slot === 'underbarrel')).toMatchObject({
      supported: false,
      action: 'N/A',
      enabled: false,
    });
    expect(launcherWithGrip.find((view) => view.slot === 'muzzle')?.action).toBe('N/A');
    expect(launcherWithGrip.find((view) => view.slot === 'magazine')?.action).toBe('N/A');
    expect(launcherWithGrip.every((view) => !view.enabled)).toBe(true);
  });

  it('mod legado acoplado em slot não suportado oferece detach e continua removível', () => {
    const pistol = makeInstance('weapon_pistol', 1, {
      mods: {
        stock: makeInstance('mod_stock_light'),
        underbarrel: makeInstance('mod_foregrip'),
      },
    });
    const views = modSocketViews({ weapon: pistol, modInHands: makeInstance('mod_optic') });
    const stock = views.find((view) => view.slot === 'stock');
    const under = views.find((view) => view.slot === 'underbarrel');

    expect(stock).toMatchObject({
      supported: false,
      compatible: false,
      action: 'detach',
      enabled: true,
      reason: 'REMOVER CORONHA · SLOT NÃO SUPORTADO',
    });
    expect(stock?.mod?.defId).toBe('mod_stock_light');
    expect(under).toMatchObject({
      supported: false,
      compatible: false,
      action: 'detach',
      enabled: true,
      reason: 'REMOVER UNDERBARREL · SLOT NÃO SUPORTADO',
    });
    expect(under?.mod?.defId).toBe('mod_foregrip');
    // Os slots suportados continuam attach com o mod em mãos.
    expect(views.find((view) => view.slot === 'optic')).toMatchObject({
      action: 'attach',
      enabled: true,
    });

    const inactive = modSocketViews({ weapon: pistol, weaponIsActive: false });
    expect(inactive.find((view) => view.slot === 'stock')).toMatchObject({
      action: 'detach',
      enabled: false,
      reason: 'SÓ A ARMA ATIVA DESACOPLA',
    });
  });

  it('sem arma preserva o contrato histórico dos 5 sockets (SEM ARMA/attach)', () => {
    const views = modSocketViews({ weapon: null, modInHands: makeInstance('mod_optic') });
    expect(views.map((view) => view.slot)).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'magazine',
      'stock',
    ]);
    expect(views.every((view) => view.supported === false)).toBe(true);
    expect(views.every((view) => view.action === 'attach')).toBe(true);
    expect(views.every((view) => view.enabled === false)).toBe(true);
    expect(views.every((view) => view.reason === 'SEM ARMA')).toBe(true);
  });
});

describe('inventoryViewMath — EMPILHAR no arraste (WP0.2)', () => {
  it('oferece merge quando a célula tem pilha do mesmo defId com espaço', () => {
    const source = gridItem('fixture_ammo', 0, 0, 40);
    const target = gridItem('fixture_ammo', 4, 0, 30);
    const grid = makeGrid(8, 6, [source, target]);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: source.instance,
        pointerCell: { x: 4, y: 0 },
        grabOffset: { x: 0, y: 0 },
      }),
    ).toMatchObject({
      kind: 'merge',
      cell: { x: 4, y: 0 },
      targetInstanceId: target.instance.instanceId,
      mergeQuantity: 30,
    });
  });

  it('cai no swap quando a pilha de destino está cheia', () => {
    const source = gridItem('fixture_ammo', 0, 0, 40);
    const target = gridItem('fixture_ammo', 4, 0, 60);
    const grid = makeGrid(8, 6, [source, target]);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: source.instance,
        pointerCell: { x: 4, y: 0 },
        grabOffset: { x: 0, y: 0 },
      }).kind,
    ).toBe('swap');
  });

  it('não empilha itens não empilháveis', () => {
    const source = gridItem('fixture_scrap', 0, 0);
    const target = gridItem('fixture_scrap', 4, 0);
    const grid = makeGrid(8, 6, [source, target]);

    expect(
      probeDrop({
        sourceGrid: grid,
        targetGrid: grid,
        defs: FIXTURE_DEFS,
        instance: source.instance,
        pointerCell: { x: 4, y: 0 },
        grabOffset: { x: 0, y: 0 },
      }).kind,
    ).not.toBe('merge');
  });
});

describe('inventoryViewMath — coronha (5º slot) no WP2.1', () => {
  it('reconhece mods de coronha e habilita só o socket stock', () => {
    const weapon = makeInstance('fixture_rifle');
    const stock = makeInstance('mod_stock_heavy');

    expect(modSlotForDef('mod_stock_heavy')).toBe('stock');
    expect(modSlotForDef('mod_stock_light')).toBe('stock');
    expect(compatibleSlots(weapon, 'mod_stock_heavy')).toEqual(['stock']);
    expect(slotAcceptsMod('stock', 'mod_stock_heavy')).toBe(true);
    expect(slotAcceptsMod('stock', 'mod_optic')).toBe(false);

    const views = modSocketViews({ weapon, modInHands: stock });
    const stockView = views.find((view) => view.slot === 'stock');
    expect(stockView).toMatchObject({
      label: 'CORONHA',
      short: 'COR',
      compatible: true,
      enabled: true,
      action: 'attach',
      reason: 'ACOPLAR CORONHA',
    });
    expect(views.filter((view) => view.enabled)).toHaveLength(1);
  });

  it('conta a coronha no resumo de mods acoplados', () => {
    const weapon = makeInstance('fixture_rifle', 1, {
      mods: {
        optic: makeInstance('mod_optic'),
        stock: makeInstance('mod_stock_light'),
      },
    });
    expect(attachedModCount(weapon)).toBe(2);
  });
});
