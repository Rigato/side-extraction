import { describe, expect, it } from 'vitest';
import {
  MULTITOOL_REQUIRED_LABEL,
  baseDisassemblyYield,
  fieldDisassemblyAvailability,
  planBaseDisassembly,
  planFieldDisassembly,
  withBaseDisassemblyBonus,
  type MultitoolGrids,
} from '../src/shared/disassemblyMath';
import {
  disassemblyYield,
  formatDisassemblyYield,
  planDisassembly,
} from '../src/shared/crafting';
import {
  ITEM_DEFS,
  MULTITOOL_ITEM_ID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';

function grid(width: number, height: number, items: GridItem[] = []): InventoryGrid {
  return { width, height, items };
}

function item(
  instanceId: string,
  defId: string,
  quantity = 1,
  durability?: number,
): ItemInstance {
  const instance: ItemInstance = { instanceId, defId, quantity };
  if (durability !== undefined) {
    instance.durability = durability;
  }
  return instance;
}

function entry(instance: ItemInstance, x = 0, y = 0): GridItem {
  return { instance, x, y };
}

function tool(instanceId = 'tool', durability?: number): ItemInstance {
  return item(instanceId, MULTITOOL_ITEM_ID, 1, durability);
}

function fieldGrids(
  backpack: GridItem[] = [],
  belt: GridItem[] = [],
  safeGrid: GridItem[] = [],
): MultitoolGrids {
  return {
    backpack: grid(8, 6, backpack),
    belt: belt.length > 0 ? grid(3, 1, belt) : null,
    safeGrid: safeGrid.length > 0 ? grid(2, 2, safeGrid) : null,
  };
}

function snapshot(value: unknown): string {
  return JSON.stringify(value);
}

describe('desmontagem em campo — exige Multitool', () => {
  it('desmonta com a ferramenta na Mochila, entregando o rendimento base e gastando 1 carga', () => {
    const pistol = item('pistol', 'weapon_pistol');
    const grids = fieldGrids([entry(pistol, 0, 0), entry(tool('tool', 3), 2, 0)]);
    const before = snapshot(grids);

    const plan = planFieldDisassembly(pistol, grids);

    expect(plan).toMatchObject({
      ok: true,
      reason: null,
      yield: { scrap: 2, electronics: 0 },
      target: 'backpack',
    });
    expect(plan.tool).toEqual({ grid: 'backpack', instanceId: 'tool', charges: 3 });
    expect(plan.grids?.backpack.items.map((entry) => entry.instance.instanceId)).toContain('tool');
    expect(plan.grids?.backpack.items.find((entry) => entry.instance.instanceId === 'tool')?.instance.durability).toBe(2);
    expect(
      plan.grids?.backpack.items
        .filter((entry) => entry.instance.defId === 'loot_scrap')
        .reduce((sum, entry) => sum + entry.instance.quantity, 0),
    ).toBe(2);
    expect(plan.grids?.backpack.items.some((entry) => entry.instance.instanceId === 'pistol')).toBe(false);
    expect(snapshot(grids)).toBe(before);
  });

  it('aceita a ferramenta no Cinto e no safeGrid do Pet', () => {
    const pistol = item('pistol', 'weapon_pistol');

    const fromBelt = planFieldDisassembly(
      pistol,
      fieldGrids([entry(pistol)], [entry(tool('belt-tool', 2))]),
    );
    expect(fromBelt.ok).toBe(true);
    expect(fromBelt.tool?.grid).toBe('belt');
    expect(fromBelt.grids?.belt?.items[0]?.instance.durability).toBe(1);

    const fromSafe = planFieldDisassembly(
      pistol,
      fieldGrids([entry(pistol)], [], [entry(tool('safe-tool', 1))]),
    );
    expect(fromSafe.ok).toBe(true);
    expect(fromSafe.tool?.grid).toBe('safeGrid');
    // Última carga: ferramenta quebrada e removida do cofre.
    expect(fromSafe.grids?.safeGrid?.items).toHaveLength(0);
  });

  it('_sem_ multitool bloqueia com reason explícito e não entrega materiais', () => {
    const pistol = item('pistol', 'weapon_pistol');
    const grids = fieldGrids([entry(pistol)]);
    const before = snapshot(grids);

    const plan = planFieldDisassembly(pistol, grids);

    expect(plan).toMatchObject({
      ok: false,
      reason: 'requires-multitool',
      yield: { scrap: 2, electronics: 0 },
      target: null,
      grids: null,
    });
    expect(snapshot(grids)).toBe(before);
  });

  it('gasta uma carga por desmontagem e remove a ferramenta na última', () => {
    let state = fieldGrids([
      entry(item('p1', 'weapon_pistol'), 0, 0),
      entry(item('p2', 'weapon_pistol'), 1, 0),
      entry(item('p3', 'weapon_pistol'), 2, 0),
      entry(tool('tool'), 3, 0),
    ]);

    const ids = ['p1', 'p2', 'p3'] as const;
    for (const [index, id] of ids.entries()) {
      const plan = planFieldDisassembly(item(id, 'weapon_pistol'), state);
      expect(plan.ok, id).toBe(true);
      expect(plan.tool?.charges).toBe(3 - index);
      const remainingTool = plan.grids?.backpack.items.find(
        (entry) => entry.instance.instanceId === 'tool',
      );
      if (index < 2) {
        expect(remainingTool?.instance.durability).toBe(2 - index);
      } else {
        expect(remainingTool).toBeUndefined();
      }
      state = plan.grids!;
    }

    expect(state.backpack.items.some((entry) => entry.instance.instanceId === 'tool')).toBe(false);
    // Sem ferramenta, o bloqueio vem antes de qualquer outra validação.
    expect(
      planFieldDisassembly(item('p4', 'weapon_pistol'), state).reason,
    ).toBe('requires-multitool');
    expect(
      planFieldDisassembly(
        item('p4', 'weapon_pistol'),
        fieldGrids([entry(tool('another-tool', 2))]),
      ).reason,
    ).toBe('source-not-found');
  });

  it('não gasta carga em itens não desmontáveis (inclusive a própria Multitool)', () => {
    const medkit = item('medkit', 'item_medkit');
    const withMedkit = fieldGrids([entry(medkit), entry(tool('tool', 2))]);

    expect(planFieldDisassembly(medkit, withMedkit)).toMatchObject({
      ok: false,
      reason: 'not-disassemblable',
      yield: null,
    });

    const multitool = item('tool', MULTITOOL_ITEM_ID);
    expect(
      planFieldDisassembly(multitool, fieldGrids([entry(multitool)])).reason,
    ).toBe('not-disassemblable');
    expect(disassemblyYield(MULTITOOL_ITEM_ID)).toBeNull();
    expect(withMedkit.backpack.items[1]?.instance.durability).toBe(2);
  });

  it('recusa sem espaço e por peso sem consumir a carga', () => {
    const pistol = item('pistol', 'weapon_pistol');
    // Com stackMax=3 as 2 sucatas cabem em UMA única pilha. Para forçar
    // 'no-space' a grade precisa ficar sem nenhuma célula livre depois que a
    // origem é removida: os dois cartões ocupam as duas células da grade 2×1.
    const noSpace: MultitoolGrids = {
      backpack: grid(2, 1, [
        entry(pistol, 0, 0),
        entry(item('key-a', 'item_keycard'), 0, 0),
        entry(item('key-b', 'item_keycard'), 1, 0),
      ]),
      belt: grid(3, 1, [entry(tool('tool', 2))]),
      safeGrid: null,
    };
    expect(planFieldDisassembly(pistol, noSpace)).toMatchObject({
      ok: false,
      reason: 'no-space',
    });
    expect(noSpace.belt?.items[0]?.instance.durability).toBe(2);

    const heavy = fieldGrids([entry(pistol), entry(tool('tool', 3), 2, 0)]);
    // Após remover a pistola (1,2 kg) e entregar 2 sucatas em uma pilha
    // (2 × 0,45 = 0,90 kg) + multitool (0,45 kg): 1,35 kg.
    expect(
      planFieldDisassembly(pistol, heavy, { beltWeightKg: 0, maxWeightKg: 1.34 }).reason,
    ).toBe('overweight');
    expect(
      planFieldDisassembly(pistol, heavy, { beltWeightKg: 0, maxWeightKg: 1.35 }).ok,
    ).toBe(true);
  });

  it('expõe disponibilidade com o label REQUER MULTITOOL para a UI', () => {
    const pistol = item('pistol', 'weapon_pistol');
    const blocked = fieldDisassemblyAvailability(pistol, fieldGrids([entry(pistol)]));
    expect(blocked).toMatchObject({
      disassemblable: true,
      requiresMultitool: true,
      label: MULTITOOL_REQUIRED_LABEL,
      charges: 0,
      tool: null,
      yield: { scrap: 2, electronics: 0 },
    });

    const ready = fieldDisassemblyAvailability(
      pistol,
      fieldGrids([entry(pistol)], [], [entry(tool('safe', 2))]),
    );
    expect(ready).toMatchObject({
      disassemblable: true,
      requiresMultitool: false,
      label: null,
      charges: 2,
    });
    expect(ready.tool?.grid).toBe('safeGrid');

    expect(
      fieldDisassemblyAvailability(item('medkit', 'item_medkit'), fieldGrids()),
    ).toMatchObject({
      disassemblable: false,
      requiresMultitool: false,
      label: null,
      yield: null,
    });
  });
});

describe('desmontagem na Base — gratuita com +20%', () => {
  it('arredonda para cima e garante pelo menos +1 sucata em todo item desmontável', () => {
    expect(withBaseDisassemblyBonus({ scrap: 1, electronics: 0 })).toEqual({
      scrap: 2,
      electronics: 0,
    });
    expect(withBaseDisassemblyBonus({ scrap: 2, electronics: 0 })).toEqual({
      scrap: 3,
      electronics: 0,
    });
    expect(withBaseDisassemblyBonus({ scrap: 6, electronics: 1 })).toEqual({
      scrap: 8,
      electronics: 2,
    });
    expect(withBaseDisassemblyBonus({ scrap: 0, electronics: 0 })).toEqual({
      scrap: 0,
      electronics: 0,
    });

    for (const def of Object.values(ITEM_DEFS)) {
      const base = disassemblyYield(def.id);
      if (!base || (base.scrap <= 0 && base.electronics <= 0)) {
        expect(baseDisassemblyYield(def.id)).toBeNull();
        continue;
      }
      const boosted = baseDisassemblyYield(def.id)!;
      expect(boosted.scrap, def.id).toBeGreaterThanOrEqual(base.scrap + 1);
      expect(boosted.electronics, def.id).toBeGreaterThanOrEqual(base.electronics);
    }

    expect(baseDisassemblyYield('weapon_pistol')).toEqual({ scrap: 3, electronics: 0 });
    expect(baseDisassemblyYield('mod_compensator')).toEqual({ scrap: 2, electronics: 0 });
    expect(baseDisassemblyYield('weapon_shotgun')).toEqual({ scrap: 8, electronics: 2 });
    expect(baseDisassemblyYield('item_medkit')).toBeNull();
    expect(baseDisassemblyYield(MULTITOOL_ITEM_ID)).toBeNull();
  });

  it('soma o bônus fixo de talento DEPOIS do +20% (WP3.2)', () => {
    expect(baseDisassemblyYield('weapon_pistol', 1, { scrapBonus: 1 })).toEqual({
      scrap: 4,
      electronics: 0,
    });
    expect(baseDisassemblyYield('item_medkit', 1, { scrapBonus: 1 })).toBeNull();
  });

  it('entrega os materiais na Stash de origem, sem Multitool e sem mutar a entrada', () => {
    const pistol = item('pistol', 'weapon_pistol');
    const stash = grid(4, 4, [entry(pistol, 0, 0)]);
    const before = snapshot(stash);

    const plan = planBaseDisassembly(pistol, { target: 'stash', grid: stash });

    expect(plan).toMatchObject({
      ok: true,
      reason: null,
      yield: { scrap: 3, electronics: 0 },
      target: 'stash',
      multitoolCost: 0,
    });
    // 3 sucatas na Base são entregues em UMA pilha (stackMax=3), não 3 instâncias.
    const scrap = plan.grid?.items.filter((entry) => entry.instance.defId === 'loot_scrap') ?? [];
    expect(scrap).toHaveLength(1);
    expect(scrap.reduce((sum, entry) => sum + entry.instance.quantity, 0)).toBe(3);
    expect(plan.grid?.items.some((entry) => entry.instance.instanceId === 'pistol')).toBe(false);
    expect(snapshot(stash)).toBe(before);
  });

  it('entrega o rendimento em pilhas que respeitam o stackMax do catálogo', () => {
    const shotgun = item('shotgun', 'weapon_shotgun');
    const stash = grid(6, 6, [entry(shotgun, 0, 0)]);

    const plan = planBaseDisassembly(shotgun, { target: 'stash', grid: stash });

    expect(plan).toMatchObject({ ok: true, yield: { scrap: 8, electronics: 2 } });
    const scrap = plan.grid?.items.filter((entry) => entry.instance.defId === 'loot_scrap') ?? [];
    const electronics = plan.grid?.items.filter((entry) => entry.instance.defId === 'loot_electronics') ?? [];
    // 8 sucatas → 3+3+2 (stackMax 3); 2 eletrônicos → 1 pilha (stackMax 5).
    expect(scrap).toHaveLength(3);
    expect(scrap.map((entry) => entry.instance.quantity)).toEqual([3, 3, 2]);
    expect(electronics).toHaveLength(1);
    expect(electronics[0]?.instance.quantity).toBe(2);
  });

  it('entrega na Mochila de origem e respeita o limite de peso apenas nela', () => {
    const pistol = item('pistol', 'weapon_pistol');
    const backpack = grid(4, 4, [entry(pistol, 0, 0)]);

    // Após remover a pistola (1,2 kg) e entregar 3 sucatas em uma pilha
    // (3 × 0,45 = 1,35 kg).
    const plan = planBaseDisassembly(pistol, { target: 'backpack', grid: backpack }, {
      beltWeightKg: 0,
      maxWeightKg: 1.35,
    });
    expect(plan).toMatchObject({ ok: true, target: 'backpack', multitoolCost: 0 });

    expect(
      planBaseDisassembly(pistol, { target: 'backpack', grid: backpack }, {
        beltWeightKg: 0,
        maxWeightKg: 1.34,
      }).reason,
    ).toBe('overweight');

    // A Stash não tem limite de peso: a mesma grade e o mesmo corte são aceitos.
    expect(
      planBaseDisassembly(pistol, { target: 'stash', grid: backpack }, {
        beltWeightKg: 0,
        maxWeightKg: 1.34,
      }).ok,
    ).toBe(true);
  });

  it('recusa sem espaço e itens não desmontáveis sem entregar nada', () => {
    const pistol = item('pistol', 'weapon_pistol');
    // stackMax=3 faz as 3 sucatas caberem em uma única célula: a grade precisa
    // estar realmente cheia (pistola + cartão na mesma célula) para falhar.
    const tiny = grid(1, 1, [entry(pistol), entry(item('key', 'item_keycard'), 0, 0)]);
    expect(
      planBaseDisassembly(pistol, { target: 'stash', grid: tiny }).reason,
    ).toBe('no-space');

    const medkit = item('medkit', 'item_medkit');
    const plan = planBaseDisassembly(
      medkit,
      { target: 'stash', grid: grid(4, 4, [entry(medkit)]) },
    );
    expect(plan).toMatchObject({ ok: false, reason: 'not-disassemblable', yield: null });
  });
});

describe('preservação das regras antigas de desmontagem', () => {
  it('mantém a tabela base de campo e o plano legado inalterados', () => {
    expect(disassemblyYield('weapon_pistol')).toEqual({ scrap: 2, electronics: 0 });
    expect(disassemblyYield('weapon_smg')).toEqual({ scrap: 4, electronics: 0 });
    expect(disassemblyYield('weapon_shotgun')).toEqual({ scrap: 6, electronics: 1 });
    expect(disassemblyYield('mod_optic')).toEqual({ scrap: 1, electronics: 1 });
    expect(disassemblyYield('equip_body_armor_basic')).toEqual({ scrap: 3, electronics: 1 });
    expect(formatDisassemblyYield(disassemblyYield('weapon_shotgun'))).toBe(
      '6× Sucata · 1× Eletrônicos',
    );

    const backpack = grid(3, 3, [entry(item('pistol', 'weapon_pistol'))]);
    const legacy = planDisassembly(backpack.items[0]!.instance, backpack);
    expect(legacy).toMatchObject({
      ok: true,
      reason: null,
      yield: { scrap: 2, electronics: 0 },
      target: 'backpack',
    });
  });

  it('a Base rende mais que o campo sem alterar o rendimento de campo', () => {
    const base = disassemblyYield('weapon_pistol')!;
    const boosted = baseDisassemblyYield('weapon_pistol')!;
    expect(boosted.scrap).toBeGreaterThan(base.scrap);
    expect(base).toEqual({ scrap: 2, electronics: 0 });
  });
});
