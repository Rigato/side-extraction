/**
 * P5.2/Item #7 — piso de loot de containers da sala do cofre.
 *
 * Congela `rollLootTable` como vazio para exercitar o caminho de fallback do
 * `createContainerContent` (o piso só entra quando a rolagem normal vem vazia).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/shared/loot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/shared/loot')>();
  return {
    ...actual,
    rollLootTable: vi.fn(() => []),
  };
});

import {
  createContainerContent,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { VAULT_LOOT_FLOOR } from '../src/shared/loot';

const BASE_DEFINITION: ContainerDefinition = {
  id: 'vault-floor-test',
  title: 'Cofre Teste',
  x: 0,
  y: 0,
  seed: 20261216,
  tableId: 'vault_crate',
};

describe('P5.2/Item #7 — piso de loot no container do cofre', () => {
  it('injeta 1× loot_scrap + 1× loot_electronics quando a rolagem vem vazia', () => {
    const content = createContainerContent({ ...BASE_DEFINITION, isVaultRoom: true });

    expect(content.items.map((entry) => entry.instance.defId)).toEqual(
      VAULT_LOOT_FLOOR.map((roll) => roll.defId),
    );
    expect(content.items.map((entry) => entry.instance.defId)).toEqual([
      'loot_scrap',
      'loot_electronics',
    ]);
    expect(content.items.map((entry) => entry.instance.quantity)).toEqual([1, 1]);
    expect(content.items).toHaveLength(2);
  });

  it('é determinístico para a mesma seed (inclusive nos instanceIds)', () => {
    const def: ContainerDefinition = { ...BASE_DEFINITION, isVaultRoom: true };
    const first = createContainerContent(def);
    const second = createContainerContent(def);

    expect(second).toEqual(first);
    const seedTag = (def.seed >>> 0).toString(36);
    expect(first.items.map((entry) => entry.instance.instanceId)).toEqual([
      `vault-floor-test-${seedTag}-01`,
      `vault-floor-test-${seedTag}-02`,
    ]);
  });

  it('não injeta piso fora da sala do cofre (isVaultRoom ausente/false)', () => {
    expect(createContainerContent(BASE_DEFINITION).items).toEqual([]);
    expect(
      createContainerContent({ ...BASE_DEFINITION, isVaultRoom: false }).items,
    ).toEqual([]);
  });

  it('não injeta piso quando habilitado e já existem rolagens (aditivo)', async () => {
    const lootModule = await import('../src/shared/loot');
    const actualRoll = await vi.importActual<typeof import('../src/shared/loot')>(
      '../src/shared/loot',
    );
    // Reaproveita a rolagem real (o mock é apenas de `rollLootTable` no módulo).
    const mockedRoll = vi.mocked(lootModule.rollLootTable);
    mockedRoll.mockImplementationOnce((table, rng) =>
      actualRoll.rollLootTable(table, rng),
    );

    const content = createContainerContent({ ...BASE_DEFINITION, isVaultRoom: true });
    expect(content.items.length).toBeGreaterThanOrEqual(3);
    expect(content.items.filter((entry) => entry.instance.defId === 'loot_electronics').length)
      .toBeGreaterThanOrEqual(1);
  });
});
