import { describe, expect, it } from 'vitest';
import {
  ITEM_DEFS,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import {
  BACKPACK_GRID_FOR_SWAP,
  CONTAINER_GRID_FOR_SWAP,
} from './fixtures/etapa4';
import {
  BACKPACK_DROP_GRID_ID,
  CONTAINER_DROP_GRID_ID,
  CONTAINER_MOVE_LABEL,
  CONTAINER_TRANSFER_MAX_WEIGHT_KG,
  CONTAINER_ZONE_LABEL,
  containerDirectionFor,
  containerEffectiveMaxWeightKg,
  containerInventoryWeightLimits,
  containerMoveCommand,
  containerMoveLabel,
  dropPreviewFor,
  dropRejectionMessage,
  formatWeightThin,
  parseDropGridId,
  resolveContainerDrop,
  sourceZoneFor,
  targetZoneFor,
  thinWeightView,
  type ContainerDropInput,
  type ContainerDropReason,
} from '../src/ui/container/containerViewMath';
import { createDefaultProgression } from '../src/shared/skills';
import type { InventoryUiState } from '../src/shared/state';

const DEFS = ITEM_DEFS;
/** Teto arbitrário dos testes genéricos de peso (48 kg legado). */
const TEST_MAX_KG = 48;

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function item(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  const instance: ItemInstance = { instanceId, defId, quantity };
  return { instance, x, y };
}

/** Caixa 8×4 com uma sucata em (0,0); mochila 8×6 vazia. */
function dropInput(
  overrides: Partial<ContainerDropInput> = {},
): ContainerDropInput {
  return {
    direction: 'toBackpack',
    instanceId: 'box-scrap',
    container: grid(8, 4, [item('box-scrap', 'loot_scrap', 0, 0)]),
    backpack: grid(8, 6, []),
    pointerCell: { x: 2, y: 2 },
    grabOffset: { x: 0, y: 0 },
    backpackWeightKg: 0,
    backpackMaxWeightKg: TEST_MAX_KG,
    defs: DEFS,
    ...overrides,
  };
}

describe('containerViewMath — direções, zonas e rótulos', () => {
  it('lê data-drop-grid apenas para as duas grades do overlay', () => {
    expect(parseDropGridId(CONTAINER_DROP_GRID_ID)).toBe('container');
    expect(parseDropGridId(BACKPACK_DROP_GRID_ID)).toBe('backpack');
    expect(parseDropGridId('stash')).toBeNull();
    expect(parseDropGridId('')).toBeNull();
    expect(parseDropGridId(undefined)).toBeNull();
  });

  it('mapeia origem/destino e rótulos por direção', () => {
    expect(containerDirectionFor('container')).toBe('toBackpack');
    expect(containerDirectionFor('backpack')).toBe('toContainer');
    expect(sourceZoneFor('toBackpack')).toBe('container');
    expect(sourceZoneFor('toContainer')).toBe('backpack');
    expect(targetZoneFor('toBackpack')).toBe('backpack');
    expect(targetZoneFor('toContainer')).toBe('container');

    expect(CONTAINER_ZONE_LABEL.container).toBe('CAIXA');
    expect(CONTAINER_ZONE_LABEL.backpack).toBe('MOCHILA');
    expect(CONTAINER_MOVE_LABEL.toBackpack).toBe('MOVER PARA MOCHILA');
    expect(CONTAINER_MOVE_LABEL.toContainer).toBe('MOVER PARA CAIXA');
    expect(containerMoveLabel('toContainer')).toBe('MOVER PARA CAIXA');
  });

  it('fallback sem mochila expõe 14 kg × 1,2 (16,8 kg), não mais 48 kg legado', () => {
    expect(CONTAINER_TRANSFER_MAX_WEIGHT_KG).toBeCloseTo(16.8, 6);
  });

  it('deriva o teto da mochila equipada + talento × 1,2 e desconta equipado/cinto', () => {
    const instance = (instanceId: string, defId: string): ItemInstance => ({
      instanceId,
      defId,
      quantity: 1,
    });
    const state: InventoryUiState = {
      revision: 1,
      stash: grid(12, 8),
      backpack: grid(3, 3),
      loadout: {
        weapon: instance('ui-weapon', 'weapon_pistol'),
        weapons: [instance('ui-weapon', 'weapon_pistol'), null],
        activeIndex: 0,
        equipment: {
          armor: instance('ui-armor', 'equip_body_armor_light'),
          helmet: null,
          belt: instance('ui-belt', 'equip_belt_basic'),
          backpack: instance('ui-bag', 'equip_backpack_pouch'),
        },
      },
      belt: { slots: 3, grid: grid(3, 1) },
      stashAvailable: true,
      weight: { kg: 0, maxKg: 18, ratio: 0, band: 'light' },
    };
    const limits = containerInventoryWeightLimits(state, DEFS);

    // P5.5: base 14 + pochete 4 + cinto básico 2 = 20 kg; teto ×1,2 = 24 kg.
    expect(limits.maxCarryLimitKg).toBeCloseTo(24, 6);
    // Pistola 1,2 + armadura leve 2,5 + cinto 0,35 + pochete 0,25 = 4,3.
    expect(limits.equippedWeightKg).toBeCloseTo(4.3, 6);
    expect(limits.beltWeightKg).toBe(0);
  });

  it('soma cinto e mochila aditivos (expedition + cinto T3) e talento logistics +6 kg', () => {
    const instance = (instanceId: string, defId: string): ItemInstance => ({
      instanceId,
      defId,
      quantity: 1,
    });
    const state: InventoryUiState = {
      revision: 1,
      stash: grid(12, 8),
      backpack: grid(10, 7),
      loadout: {
        weapon: null,
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: instance('ui-belt-t3', 'equip_belt_t3'),
          backpack: instance('ui-bag-exp', 'equip_backpack_expedition'),
        },
      },
      belt: { slots: 5, grid: grid(5, 1) },
      stashAvailable: true,
      weight: { kg: 0, maxKg: 48, ratio: 0, band: 'light' },
      progression: {
        level: 6,
        xp: 5950,
        unspentPoints: 0,
        allocated: {
          ...createDefaultProgression().allocated,
          logistics_capacity: 1,
        },
      },
    };
    const limits = containerInventoryWeightLimits(state, DEFS);

    // Base 14 + expedição 28 + cinto T3 6 + logistics 6 = 54 nominal;
    // teto ×1,2 = 64,8 kg.
    expect(limits.maxCarryLimitKg).toBeCloseTo(64.8, 6);
    expect(limits.equippedWeightKg).toBeCloseTo(1.2 + 0.55, 6);
  });
});

describe('containerViewMath — queda caixa → mochila', () => {
  it('move para a célula apontada com o canto do item', () => {
    const plan = resolveContainerDrop(
      dropInput({ pointerCell: { x: 3, y: 1 } }),
    );

    expect(plan).toEqual({
      kind: 'move',
      cell: { x: 3, y: 1 },
      targetInstanceId: null,
      reason: null,
    });
  });

  it('prende o canto superior esquerdo dentro da grade (clamp)', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-medkit-large',
        container: grid(8, 4, [
          item('box-medkit-large', 'item_medkit_large', 0, 0),
        ]),
        pointerCell: { x: 7, y: 5 },
      }),
    );

    // Medkit Tático 2×1 no canto inferior direito da mochila 8×6: x máximo é 6, y máximo 5.
    expect(plan.kind).toBe('move');
    expect(plan.cell).toEqual({ x: 6, y: 5 });
  });

  it('prende eletrônicos 1×1 no canto inferior direito (7,5)', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-electronics',
        container: grid(8, 4, [
          item('box-electronics', 'loot_electronics', 0, 0),
        ]),
        pointerCell: { x: 7, y: 5 },
      }),
    );

    // P5.5: eletrônicos são 1×1; o canto máximo na mochila 8×6 é (7,5).
    expect(plan.kind).toBe('move');
    expect(plan.cell).toEqual({ x: 7, y: 5 });
  });

  it('desconta o deslocamento do ponto agarrado', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-electronics',
        container: grid(8, 4, [
          item('box-electronics', 'loot_electronics', 0, 0),
        ]),
        pointerCell: { x: 4, y: 3 },
        grabOffset: { x: 1, y: 1 },
      }),
    );

    expect(plan.cell).toEqual({ x: 3, y: 2 });
  });

  it('indica swap quando a célula ocupada permite a troca', () => {
    // Eletrônicos (diferente da sucata do destino) não fundem: o alvo vira swap.
    const plan = resolveContainerDrop({
      direction: 'toBackpack',
      instanceId: 'fixture-swap-electronics',
      container: CONTAINER_GRID_FOR_SWAP,
      backpack: BACKPACK_GRID_FOR_SWAP,
      pointerCell: { x: 0, y: 0 },
      grabOffset: { x: 0, y: 0 },
      backpackWeightKg: 0.5,
      backpackMaxWeightKg: CONTAINER_TRANSFER_MAX_WEIGHT_KG,
      defs: DEFS,
    });

    expect(plan).toEqual({
      kind: 'swap',
      cell: { x: 0, y: 0 },
      targetInstanceId: 'fixture-swap-bag-scrap',
      reason: null,
    });
  });

  it('rejeita a troca quando o item do destino não cabe na origem', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-electronics',
        container: grid(4, 3, [
          item('box-electronics', 'loot_electronics', 1, 0),
        ]),
        backpack: grid(8, 6, [item('bag-shotgun', 'weapon_shotgun', 0, 0)]),
        pointerCell: { x: 0, y: 0 },
        backpackWeightKg: 4.4,
      }),
    );

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('destino-ocupado');
    expect(plan.cell).toEqual({ x: 0, y: 0 });
    expect(plan.targetInstanceId).toBe('bag-shotgun');
  });

  it('rejeita por falta de espaço quando o footprint não cabe', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-armor',
        container: grid(8, 4, [item('box-armor', 'equip_body_armor_basic', 0, 0)]),
        backpack: grid(8, 1),
        pointerCell: { x: 2, y: 0 },
      }),
    );

    expect(plan).toEqual({
      kind: 'invalid',
      cell: { x: 2, y: 0 },
      targetInstanceId: null,
      reason: 'sem-espaco',
    });
  });

  it('rejeita quando o peso projetado excede o limite da mochila', () => {
    // 47,6 + 0,45 (sucata P5.5) = 48,05 kg > 48 kg.
    const plan = resolveContainerDrop(
      dropInput({ backpackWeightKg: 47.6, pointerCell: { x: 2, y: 2 } }),
    );

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('peso-excedido');
  });

  it('aceita exatamente no limite (48 kg)', () => {
    // 47,55 + 0,45 (sucata P5.5) = 48,0 kg.
    const plan = resolveContainerDrop(
      dropInput({ backpackWeightKg: 47.55, pointerCell: { x: 2, y: 2 } }),
    );

    expect(plan.kind).toBe('move');
  });

  it('no swap, desconta o peso do item que sai da mochila', () => {
    const plan = resolveContainerDrop(
      dropInput({
        container: grid(8, 4, [item('box-scrap', 'loot_scrap', 0, 0)]),
        backpack: grid(8, 6, [item('bag-shotgun', 'weapon_shotgun', 0, 0)]),
        pointerCell: { x: 0, y: 0 },
        backpackWeightKg: 47.6,
      }),
    );

    // 47,6 + 0,45 − 4,4 = 43,65 kg: a troca libera peso.
    expect(plan.kind).toBe('swap');
    expect(plan.targetInstanceId).toBe('bag-shotgun');
  });
});

describe('containerViewMath — cinto equipado consome o teto da mochila', () => {
  it('desconta o cinto do teto e satura em zero', () => {
    expect(containerEffectiveMaxWeightKg()).toBe(
      CONTAINER_TRANSFER_MAX_WEIGHT_KG,
    );
    expect(containerEffectiveMaxWeightKg(48)).toBe(48);
    expect(containerEffectiveMaxWeightKg(48, 0)).toBe(48);
    expect(containerEffectiveMaxWeightKg(48, 1)).toBe(47);
    expect(containerEffectiveMaxWeightKg(48, 50)).toBe(0);
    expect(containerEffectiveMaxWeightKg(48, Number.NaN)).toBe(48);
    expect(containerEffectiveMaxWeightKg(48, -2)).toBe(48);
    expect(containerEffectiveMaxWeightKg(48, 1, 4)).toBe(43);
    expect(containerEffectiveMaxWeightKg(48, 1, Number.NaN)).toBe(47);
  });

  it('equipamento vestido também consome o teto da mochila', () => {
    // Teto efetivo 48 − cinto 1 − equipado 3 = 44; mochila 43,6 + sucata 0,45 = 44,05 > 44.
    const plan = resolveContainerDrop(
      dropInput({
        backpackWeightKg: 43.6,
        beltWeightKg: 1,
        equippedWeightKg: 3,
        pointerCell: { x: 2, y: 2 },
      }),
    );

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('peso-excedido');
  });

  it('recusa quando mochila + cinto passariam de 48 kg', () => {
    // Mochila 47,5 + sucata 0,45 = 47,95; o cinto de 1 kg deixa o teto em 47.
    const plan = resolveContainerDrop(
      dropInput({
        backpackWeightKg: 47.5,
        beltWeightKg: 1,
        pointerCell: { x: 2, y: 2 },
      }),
    );

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('peso-excedido');
  });

  it('sem cinto (ausente ou 0) mantém o teto de 48 kg', () => {
    const semCinto = resolveContainerDrop(
      dropInput({ backpackWeightKg: 47.55, pointerCell: { x: 2, y: 2 } }),
    );
    const cintoZero = resolveContainerDrop(
      dropInput({
        backpackWeightKg: 47.55,
        beltWeightKg: 0,
        pointerCell: { x: 2, y: 2 },
      }),
    );

    expect(semCinto.kind).toBe('move');
    expect(cintoZero.kind).toBe('move');
  });

  it('aceita exatamente no teto reduzido pelo cinto (48 − 0,5 kg)', () => {
    // Teto efetivo 47,5: mochila 47,05 + sucata 0,45 = 47,5.
    const noLimite = resolveContainerDrop(
      dropInput({
        backpackWeightKg: 47.05,
        beltWeightKg: 0.5,
        pointerCell: { x: 2, y: 2 },
      }),
    );
    const acima = resolveContainerDrop(
      dropInput({
        backpackWeightKg: 47.06,
        beltWeightKg: 0.5,
        pointerCell: { x: 2, y: 2 },
      }),
    );

    expect(noLimite.kind).toBe('move');
    expect(acima.kind).toBe('invalid');
    expect(acima.reason).toBe('peso-excedido');
  });

  it('auto com cinto antecipa o aviso de peso excedido', () => {
    const plan = resolveContainerDrop(
      dropInput({
        pointerCell: null,
        backpackWeightKg: 47.5,
        beltWeightKg: 1,
      }),
    );

    expect(plan.kind).toBe('auto');
    expect(plan.reason).toBe('peso-excedido');
  });

  it('no swap o item que sai da mochila devolve espaço mesmo com cinto', () => {
    const plan = resolveContainerDrop(
      dropInput({
        container: grid(8, 4, [item('box-scrap', 'loot_scrap', 0, 0)]),
        backpack: grid(8, 6, [item('bag-shotgun', 'weapon_shotgun', 0, 0)]),
        pointerCell: { x: 0, y: 0 },
        backpackWeightKg: 47.6,
        beltWeightKg: 1,
      }),
    );

    // 47,6 + 0,45 − 4,4 = 43,65 kg, abaixo do teto efetivo de 47 kg.
    expect(plan.kind).toBe('swap');
    expect(plan.targetInstanceId).toBe('bag-shotgun');
  });
});

describe('containerViewMath — queda mochila → caixa', () => {
  it('move para a célula apontada sem aplicar limite de peso', () => {
    const plan = resolveContainerDrop({
      direction: 'toContainer',
      instanceId: 'bag-medkit',
      container: grid(8, 4),
      backpack: grid(8, 6, [item('bag-medkit', 'item_medkit', 0, 0)]),
      pointerCell: { x: 3, y: 1 },
      grabOffset: { x: 0, y: 0 },
      // Acima do limite e com cinto pesado: guardar na caixa não é limitado.
      backpackWeightKg: 60,
      beltWeightKg: 20,
      backpackMaxWeightKg: CONTAINER_TRANSFER_MAX_WEIGHT_KG,
      defs: DEFS,
    });

    expect(plan).toEqual({
      kind: 'move',
      cell: { x: 3, y: 1 },
      targetInstanceId: null,
      reason: null,
    });
  });
});

describe('containerViewMath — autoPlace e falhas', () => {
  it('sem célula válida devolve auto com o plano limpo', () => {
    const plan = resolveContainerDrop(dropInput({ pointerCell: null }));

    expect(plan).toEqual({
      kind: 'auto',
      cell: null,
      targetInstanceId: null,
      reason: null,
    });
  });

  it('auto antecipa peso excedido e falta de espaço como aviso', () => {
    const heavy = resolveContainerDrop(
      dropInput({ pointerCell: null, backpackWeightKg: 47.8 }),
    );
    const full = resolveContainerDrop({
      direction: 'toContainer',
      instanceId: 'bag-key',
      container: grid(1, 1, [item('box-key', 'item_keycard', 0, 0)]),
      backpack: grid(8, 6, [item('bag-key', 'item_keycard', 0, 0)]),
      pointerCell: null,
      grabOffset: { x: 0, y: 0 },
      backpackWeightKg: 0.5,
      backpackMaxWeightKg: CONTAINER_TRANSFER_MAX_WEIGHT_KG,
      defs: DEFS,
    });

    expect(heavy.kind).toBe('auto');
    expect(heavy.reason).toBe('peso-excedido');
    expect(full.kind).toBe('auto');
    expect(full.reason).toBe('sem-espaco');
  });

  it('devolve invalid quando a instância não existe na origem', () => {
    const plan = resolveContainerDrop(dropInput({ instanceId: 'fantasma' }));

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('item-ausente');
    expect(plan.cell).toBeNull();
  });

  it('assume 1×1 e peso 0 quando a definição é desconhecida (defs nulo)', () => {
    const plan = resolveContainerDrop(dropInput({ defs: null }));

    expect(plan.kind).toBe('move');
    expect(plan.cell).toEqual({ x: 2, y: 2 });
  });
});

describe('containerViewMath — comando emitido', () => {
  it('leva x/y quando o plano tem célula', () => {
    const plan = resolveContainerDrop(
      dropInput({ pointerCell: { x: 3, y: 1 } }),
    );
    const payload = containerMoveCommand('toBackpack', 'box-scrap', plan);

    expect(payload).toEqual({
      direction: 'toBackpack',
      instanceId: 'box-scrap',
      x: 3,
      y: 1,
    });
  });

  it('auto sai SEM x/y para o backend usar autoPlace', () => {
    const plan = resolveContainerDrop(dropInput({ pointerCell: null }));
    const payload = containerMoveCommand('toBackpack', 'box-scrap', plan);

    expect(payload).toEqual({
      direction: 'toBackpack',
      instanceId: 'box-scrap',
    });
    expect('x' in payload).toBe(false);
    expect('y' in payload).toBe(false);
  });

  it('converte o plano na prévia da grade', () => {
    const footprint = { w: 1, h: 1 };
    const move = resolveContainerDrop(dropInput());
    const auto = resolveContainerDrop(dropInput({ pointerCell: null }));

    expect(dropPreviewFor(move, footprint)).toEqual({
      cell: { x: 2, y: 2 },
      footprint,
      kind: 'move',
    });
    expect(dropPreviewFor(auto, footprint)).toBeNull();
    expect(dropPreviewFor(null, footprint)).toBeNull();
  });

  it('tem mensagem para todos os motivos, com fallback', () => {
    const reasons: readonly ContainerDropReason[] = [
      'item-ausente',
      'sem-espaco',
      'destino-ocupado',
      'peso-excedido',
    ];

    for (const reason of reasons) {
      expect(dropRejectionMessage(reason).length).toBeGreaterThan(0);
    }
    expect(dropRejectionMessage(null)).toBe('Não foi possível mover o item.');
    expect(dropRejectionMessage('peso-excedido', 30)).toBe(
      'Peso máximo da mochila excedido (30 kg).',
    );
    expect(dropRejectionMessage('peso-excedido')).toBe(
      'Peso máximo da mochila excedido.',
    );
  });
});

describe('containerViewMath — peso fino do rodapé', () => {
  it('formata kg/máximo com uma casa no atual', () => {
    expect(formatWeightThin(12.44, 40)).toBe('12.4 / 40 KG');
    expect(formatWeightThin(0, 40)).toBe('0.0 / 40 KG');
    expect(formatWeightThin(Number.NaN, 40)).toBe('0.0 / 40 KG');
    expect(formatWeightThin(-3, -1)).toBe('0.0 / 0 KG');
  });

  it('deriva percentual e faixa do peso publicado', () => {
    const weight: InventoryUiState['weight'] = {
      kg: 20,
      maxKg: 40,
      ratio: 0.5,
      band: 'nominal',
    };
    const view = thinWeightView(weight);

    expect(view.label).toBe('20.0 / 40 KG');
    expect(view.band).toBe('nominal');
    expect(view.ratio).toBe(0.5);
    expect(view.percent).toBeCloseTo((0.5 / 1.2) * 100, 6);
  });

  it('satura a barra em 100% na sobrecarga e trata estado ausente', () => {
    expect(
      thinWeightView({ kg: 55, maxKg: 40, ratio: 1.5, band: 'overloaded' })
        .percent,
    ).toBe(100);
    expect(
      thinWeightView({ kg: 10, maxKg: 40, ratio: Number.NaN, band: 'light' })
        .percent,
    ).toBe(0);
    expect(thinWeightView(null).label).toBe('—');
    expect(thinWeightView(undefined).percent).toBe(0);
  });
});

describe('containerViewMath — MERGE no arraste (WP0.2)', () => {
  it('prevê empilhamento quando a célula tem o mesmo calibre com espaço', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-ammo',
        container: grid(8, 4, [item('box-ammo', 'ammo_9mm', 0, 0, 60)]),
        backpack: grid(8, 6, [item('bag-ammo', 'ammo_9mm', 2, 2, 90)]),
        pointerCell: { x: 2, y: 2 },
        backpackWeightKg: 0.9,
      }),
    );

    expect(plan).toMatchObject({
      kind: 'merge',
      cell: { x: 2, y: 2 },
      targetInstanceId: 'bag-ammo',
      mergeQuantity: 30,
      reason: null,
    });
  });

  it('limita o merge previsto pelo peso disponível', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-ammo',
        container: grid(8, 4, [item('box-ammo', 'ammo_9mm', 0, 0, 100)]),
        backpack: grid(8, 6, [item('bag-ammo', 'ammo_9mm', 2, 2, 90)]),
        pointerCell: { x: 2, y: 2 },
        backpackWeightKg: 0.925,
        backpackMaxWeightKg: 1,
      }),
    );

    expect(plan).toMatchObject({ kind: 'merge', mergeQuantity: 5 });
  });

  it('rejeita por peso quando nenhuma unidade cabe no merge', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-ammo',
        container: grid(8, 4, [item('box-ammo', 'ammo_9mm', 0, 0, 60)]),
        backpack: grid(8, 6, [item('bag-ammo', 'ammo_9mm', 2, 2, 90)]),
        pointerCell: { x: 2, y: 2 },
        backpackWeightKg: 1,
        backpackMaxWeightKg: 1,
      }),
    );

    expect(plan.kind).toBe('invalid');
    expect(plan.reason).toBe('peso-excedido');
  });

  it('swap continua quando a pilha de destino está cheia', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-ammo',
        container: grid(8, 4, [item('box-ammo', 'ammo_9mm', 0, 0, 60)]),
        backpack: grid(8, 6, [item('bag-ammo', 'ammo_9mm', 2, 2, 120)]),
        pointerCell: { x: 2, y: 2 },
        backpackWeightKg: 1.2,
      }),
    );

    expect(plan).toMatchObject({ kind: 'swap', targetInstanceId: 'bag-ammo' });
  });

  it('transferência rápida sem célula aceita merge parcial mesmo sem espaço livre', () => {
    const plan = resolveContainerDrop(
      dropInput({
        instanceId: 'box-ammo',
        container: grid(8, 4, [item('box-ammo', 'ammo_9mm', 0, 0, 60)]),
        // Mochila 1×1 ocupada pela pilha parcial do mesmo calibre.
        backpack: grid(1, 1, [item('bag-ammo', 'ammo_9mm', 0, 0, 90)]),
        pointerCell: null,
        backpackWeightKg: 0.9,
      }),
    );

    expect(plan).toEqual({
      kind: 'auto',
      cell: null,
      targetInstanceId: null,
      reason: null,
    });
  });

  it('dropPreviewFor preserva o kind merge', () => {
    const preview = dropPreviewFor(
      {
        kind: 'merge',
        cell: { x: 2, y: 2 },
        targetInstanceId: 'bag-ammo',
        reason: null,
        mergeQuantity: 15,
      },
      { w: 1, h: 1 },
    );

    expect(preview).toEqual({
      cell: { x: 2, y: 2 },
      footprint: { w: 1, h: 1 },
      kind: 'merge',
    });
  });
});
