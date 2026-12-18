import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import { SaveSystem, type StorageLike } from '../../src/game/systems/SaveSystem';
import type { BasePanelId } from '../../src/shared/baseSceneMath';
import { createDefaultBiomeProgress } from '../../src/shared/biomes';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { ItemInstance } from '../../src/shared/items';
import { ITEM_DEFS } from '../../src/shared/items';
import type { InventoryUiState } from '../../src/shared/state';
import { getRepairCosts } from '../../src/shared/durability';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { fixedNow, makeGrid, makeInventoryState, makeItem, makeSave } from './helpers';

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

/**
 * Inventário elegível ao EQUIPAMENTO BÁSICO (regra estrita P5.1): nenhuma arma
 * e nenhuma munição em loadout, mochila, cinto, stash ou cofre do Pet.
 */
function makeKitEligibleState(withMedkit = false): InventoryUiState {
  const base = makeInventoryState();
  return makeInventoryState({
    stash: makeGrid(12, 8, []),
    backpack: makeGrid(
      8,
      6,
      withMedkit
        ? [{ instance: makeItem('kit-medkit', 'item_medkit'), x: 0, y: 0 }]
        : [],
    ),
    belt: { slots: 3, grid: makeGrid(3, 1, []) },
    safeGrid: makeGrid(2, 2, []),
    loadout: {
      ...base.loadout,
      weapon: null,
      weapons: [null, null],
      activeIndex: 0,
    },
  });
}

/**
 * P5.10: jogador sem NENHUMA mochila (nem equipada, nem na stash/outras
 * grades) — cenário pós-morte que aciona a Pochete de mochila anti-softlock.
 */
function makeNoBackpackState(withMedkit = false): InventoryUiState {
  const state = makeKitEligibleState(withMedkit);
  return {
    ...state,
    loadout: {
      ...state.loadout,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: null,
      },
    },
  };
}

const NO_AMMO_TOOLTIP =
  'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet)';
const EMPTY_GRANT_TOOLTIP =
  'Grant vazio: há arma ou munição em alguma grade (loadout, mochila, cinto, stash ou cofre do Pet); nada a repor.';

const PANEL_TITLES: Readonly<Record<BasePanelId, string>> = {
  stash: 'STASH & EQUIPAMENTO',
  trader: 'COMERCIANTE',
  craft: 'BANCADA',
  raid: 'ELEVADOR // INCURSÃO',
  expansion: 'EXPANSÃO DA BASE',
  infirmary: 'ALA MÉDICA',
};

function expansionState(overrides: Parameters<typeof makeInventoryState>[0] = {}) {
  const materials = [
    ...Array.from({ length: 22 }, (_, index) => ({
      instance: makeItem(`mat-scrap-${index + 1}`, 'loot_scrap'),
      x: index % 12,
      y: Math.floor(index / 12),
    })),
    ...Array.from({ length: 11 }, (_, index) => ({
      instance: makeItem(`mat-elec-${index + 1}`, 'loot_electronics'),
      x: index % 12,
      y: 2 + Math.floor(index / 12) * 2,
    })),
    ...Array.from({ length: 6 }, (_, index) => ({
      instance: makeItem(`mat-med-${index + 1}`, 'loot_medsupplies'),
      x: index,
      y: 4,
    })),
  ];
  return makeInventoryState({
    credits: 5000,
    stash: makeGrid(12, 8, materials),
    backpack: makeGrid(8, 6, []),
    baseWings: { unlocked: [1] },
    preRaidBuff: null,
    ...overrides,
  });
}

/* -------------------------------------------------------------------------- */
/* P5.4 — modal focado, um totem = um painel                                  */
/* -------------------------------------------------------------------------- */

describe('BaseOverlay — painel focado (P5.4)', () => {
  function ShelterHarness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Abrir abrigo</button>
        <button type="button" onClick={() => setOpen(false)}>Sair do abrigo</button>
        {open ? <BaseOverlay state={makeInventoryState()} seed={42} /> : null}
      </>
    );
  }

  it('foco entra no dialog do abrigo e volta ao gatilho ao sair', async () => {
    const user = userEvent.setup();
    render(<ShelterHarness />);
    const trigger = screen.getByRole('button', { name: 'Abrir abrigo' });

    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Abrigo' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    for (let index = 0; index < 8; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Sair do abrigo' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('não existe barra global de abas (tablist) dentro do modal', () => {
    render(<BaseOverlay state={makeInventoryState()} />);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    for (const tab of [
      'LOADOUT & STASH', 'COMERCIANTE', 'CONSTRUÇÃO', 'BANCADA', 'ALA MÉDICA',
    ]) {
      expect(screen.queryByRole('tab', { name: tab })).toBeNull();
      expect(document.querySelector(`[data-base-tab="${tab}"]`)).toBeNull();
    }
  });

  it('cada initialPanel renderiza somente o seu painel e o título curto correspondente', () => {
    const expectedRegion: Record<BasePanelId, string> = {
      stash: 'Item e detalhes',
      trader: 'Comerciante',
      craft: 'Bancada',
      raid: 'Seletor de destino',
      expansion: 'Construção da Base',
      infirmary: 'Ala Médica',
    };
    const state = makeInventoryState({ credits: 500, petUnlocked: true });

    for (const panel of Object.keys(PANEL_TITLES) as BasePanelId[]) {
      const view = render(<BaseOverlay state={state} initialPanel={panel} />);
      expect(screen.getByRole('heading', { name: PANEL_TITLES[panel] })).toBeTruthy();
      expect(screen.getByRole('region', { name: expectedRegion[panel] })).toBeTruthy();
      for (const other of (Object.keys(expectedRegion) as BasePanelId[])) {
        if (other === panel) continue;
        expect(screen.queryByRole('region', { name: expectedRegion[other] }), `${panel}/${other}`).toBeNull();
      }
      view.unmount();
    }
  });

  it('o seletor de destino e ENTRAR NA INCURSÃO aparecem somente em raid', () => {
    const state = makeInventoryState({ credits: 500 });
    for (const panel of ['stash', 'trader', 'craft', 'expansion', 'infirmary'] as const) {
      const view = render(<BaseOverlay state={state} initialPanel={panel} />);
      expect(screen.queryByRole('region', { name: 'Seletor de destino' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'ENTRAR NA INCURSÃO' })).toBeNull();
      view.unmount();
    }
    render(<BaseOverlay state={state} initialPanel="raid" />);
    expect(screen.getByRole('region', { name: 'Seletor de destino' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' })).toBeTruthy();
  });

  it('EQUIPAMENTO BÁSICO aparece somente em stash; FECHAR [ESC] em todos os painéis', () => {
    const state = makeInventoryState();
    for (const panel of Object.keys(PANEL_TITLES) as BasePanelId[]) {
      const view = render(<BaseOverlay state={state} initialPanel={panel} />);
      expect(screen.getByRole('button', { name: 'FECHAR [ESC]' })).toBeTruthy();
      if (panel === 'stash') {
        expect(screen.getByRole('button', { name: 'EQUIPAMENTO BÁSICO' })).toBeTruthy();
      } else {
        expect(screen.queryByRole('button', { name: 'EQUIPAMENTO BÁSICO' })).toBeNull();
      }
      view.unmount();
    }
  });

  it('badges contextuais: SALDO sempre, SETORES/EXTRAÇÕES só em raid e cofre só no painel quando liberado', () => {
    const unlocked = makeInventoryState({ credits: 1234, petUnlocked: true });
    const locked = makeInventoryState({ credits: 1234, petUnlocked: false });

    const stash = render(<BaseOverlay state={unlocked} initialPanel="stash" />);
    expect(screen.getByText('SALDO 1234 CR')).toBeTruthy();
    expect(screen.queryByText(/COFRE PET \d+\/\d+/)).toBeNull();
    expect(screen.getByRole('region', { name: 'Cofre pet (seguro)' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('SETORES ');
    stash.unmount();

    const lockedStash = render(<BaseOverlay state={locked} initialPanel="stash" />);
    expect(screen.getByText('SALDO 1234 CR')).toBeTruthy();
    expect(screen.queryByText(/COFRE PET/)).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Cofre pet (seguro)' }),
    ).toBeNull();
    expect(document.body.textContent).not.toContain('BLOQUEADO');
    lockedStash.unmount();

    const raid = render(<BaseOverlay state={unlocked} initialPanel="raid" />);
    expect(screen.getByText('SALDO 1234 CR')).toBeTruthy();
    expect(screen.getByText(/SETORES 1\/4 · EXTRAÇÕES 0/)).toBeTruthy();
    expect(screen.queryByText(/COFRE PET/)).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Cofre pet (seguro)' }),
    ).toBeNull();
  });

  it('cabeçalho/rodapé enxutos: sem SEED, REV, ABRIGO // REARMAR, AudioControls, HARD RESET, TALENTOS ou MENU PRINCIPAL', () => {
    render(<BaseOverlay state={makeInventoryState({ credits: 500 })} seed={42} />);
    const dialog = screen.getByRole('dialog', { name: 'Abrigo' });
    for (const text of [
      'SEED 0x0000002A', 'REV 007', 'ABRIGO // REARMAR E RETORNAR',
      'HARD RESET', 'MENU PRINCIPAL', 'STASH N · MOCHILA',
    ]) {
      expect(dialog.textContent, text).not.toContain(text);
    }
    expect(screen.queryByRole('button', { name: 'TALENTOS' })).toBeNull();
    expect(screen.queryByRole('button', { name: /HARD RESET/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'MENU PRINCIPAL' })).toBeNull();
  });

  it('ui:basePanel troca diretamente o painel focado (sem abas)', () => {
    render(<BaseOverlay state={makeInventoryState()} initialPanel="stash" />);
    expect(screen.getByRole('heading', { name: 'STASH & EQUIPAMENTO' })).toBeTruthy();

    act(() => gameBus.publishBasePanel('trader'));
    expect(screen.getByRole('heading', { name: 'COMERCIANTE' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Comerciante' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Item e detalhes' })).toBeNull();

    act(() => gameBus.publishBasePanel('raid'));
    expect(screen.getByRole('heading', { name: 'ELEVADOR // INCURSÃO' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Seletor de destino' })).toBeTruthy();

    act(() => gameBus.publishBasePanel('expansion'));
    expect(screen.getByRole('heading', { name: 'EXPANSÃO DA BASE' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Construção da Base' })).toBeTruthy();
  });

  it('FECHAR [ESC] e a tecla Esc emitem cmd:closeUi', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:closeUi'][] = [];
    const unsubscribe = gameBus.on('cmd:closeUi', (payload) => commands.push(payload));
    render(<BaseOverlay state={makeInventoryState()} initialPanel="craft" />);

    await user.click(screen.getByRole('button', { name: 'FECHAR [ESC]' }));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Abrigo' }), { key: 'Escape' });
    expect(commands).toEqual([undefined, undefined]);
    unsubscribe();
  });
});

/* -------------------------------------------------------------------------- */
/* Ações preservadas                                                          */
/* -------------------------------------------------------------------------- */

describe('BaseOverlay — EQUIPAMENTO BÁSICO (regra estrita P5.1)', () => {
  function kitButton(): HTMLButtonElement {
    return screen.getByRole('button', { name: 'EQUIPAMENTO BÁSICO' }) as HTMLButtonElement;
  }

  it('publica cmd:requestBasicKit quando há grant', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:requestBasicKit'][] = [];
    const unsubscribe = gameBus.on('cmd:requestBasicKit', (payload) => {
      commands.push(payload);
    });
    render(<BaseOverlay state={makeKitEligibleState()} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    await user.click(kitButton());
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('habilitado sem arma/munição promete pistola, 45× 9mm e 1 medkit', () => {
    render(<BaseOverlay state={makeKitEligibleState()} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      `${NO_AMMO_TOOLTIP}: solicita pistola, 45× 9mm e 1 medkit.`,
    );
  });

  it('habilitado com medkit existente não promete medkit', () => {
    render(<BaseOverlay state={makeKitEligibleState(true)} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      `${NO_AMMO_TOOLTIP}: solicita pistola e 45× 9mm; não entrega medkit porque já existe ao menos 1 medkit em alguma grade.`,
    );
  });

  it('desabilitado quando há arma ou munição em qualquer grade', () => {
    const state = makeKitEligibleState();
    const cases: InventoryUiState[] = [
      { ...state, stash: makeGrid(12, 8, [{ instance: makeItem('p', 'weapon_pistol'), x: 0, y: 0 }]) },
      { ...state, backpack: makeGrid(8, 6, [{ instance: makeItem('a', 'ammo_9mm', 30), x: 0, y: 0 }]) },
      { ...state, stash: makeGrid(12, 8, [{ instance: makeItem('a2', 'ammo_9mm', 60), x: 0, y: 0 }]) },
      { ...state, safeGrid: makeGrid(2, 2, [{ instance: makeItem('s', 'ammo_12g', 8), x: 0, y: 0 }]) },
      {
        ...state,
        belt: { slots: 3, grid: makeGrid(3, 1, [{ instance: makeItem('b', 'ammo_9mm', 12), x: 0, y: 0 }]) },
      },
    ];
    for (const [index, fixture] of cases.entries()) {
      const view = render(<BaseOverlay state={fixture} seed={null} />);
      expect(kitButton().disabled, `caso ${index}`).toBe(true);
      expect(kitButton().title, `caso ${index}`).toBe(EMPTY_GRANT_TOOLTIP);
      view.unmount();
    }
  });

  it('sem inventário mantém o botão liberado com aviso de validação do backend', () => {
    render(<BaseOverlay state={null} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      'Inventário indisponível: botão liberado; o backend valida o grant e responde com toast.',
    );
  });

  it('sem mochila mas armado: habilita a Pochete de mochila (anti-softlock) e emite cmd:requestBasicKit', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:requestBasicKit'][] = [];
    const unsubscribe = gameBus.on('cmd:requestBasicKit', (payload) => {
      commands.push(payload);
    });
    const noBackpack = makeNoBackpackState();
    const smg = makeItem('p510-smg', 'weapon_smg');
    const state: InventoryUiState = {
      ...noBackpack,
      loadout: {
        ...noBackpack.loadout,
        weapon: smg,
        weapons: [smg, null],
      },
    };

    render(<BaseOverlay state={state} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      'Sem mochila em nenhuma grade: concede apenas 1× Pochete de mochila (anti-softlock, grade 3×3); há arma ou munição em alguma grade, então não repõe pistola, munição ou medkit.',
    );
    await user.click(kitButton());
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('sem mochila e sem recursos: habilita kit completo + Pochete de mochila', () => {
    render(<BaseOverlay state={makeNoBackpackState()} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet) e sem mochila em nenhuma grade: solicita pistola, 45× 9mm, 1 medkit e 1× Pochete de mochila (anti-softlock, grade 3×3).',
    );
  });

  it('sem mochila com medkit existente: não promete medkit mas inclui a Pochete', () => {
    render(<BaseOverlay state={makeNoBackpackState(true)} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet) e sem mochila em nenhuma grade: solicita pistola, 45× 9mm e 1× Pochete de mochila (anti-softlock, grade 3×3); não entrega medkit porque já existe ao menos 1 medkit em alguma grade.',
    );
  });

  it('mochila apenas na stash mantém os tooltips legados e bloqueia o kit quando armado', () => {
    const noBackpack = makeNoBackpackState();
    const withStashBackpack: InventoryUiState = {
      ...noBackpack,
      stash: makeGrid(12, 8, [
        { instance: makeItem('stash-bag', 'equip_backpack_basic'), x: 0, y: 0 },
      ]),
    };

    const empty = render(<BaseOverlay state={withStashBackpack} seed={null} />);
    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      `${NO_AMMO_TOOLTIP}: solicita pistola, 45× 9mm e 1 medkit.`,
    );
    expect(kitButton().title).not.toContain('Pochete');
    empty.unmount();

    const smg = makeItem('p510-stash-smg', 'weapon_smg');
    const armed: InventoryUiState = {
      ...withStashBackpack,
      loadout: {
        ...withStashBackpack.loadout,
        weapon: smg,
        weapons: [smg, null],
      },
    };
    render(<BaseOverlay state={armed} seed={null} />);
    expect(kitButton().disabled).toBe(true);
    expect(kitButton().title).toBe(EMPTY_GRANT_TOOLTIP);
    expect(kitButton().title).not.toContain('Pochete');
  });
});

describe('BaseOverlay — REPARAR no Abrigo (WP2.1)', () => {
  it('mostra o novo custo convexo (391 CR / 6× Sucata) e repara com créditos/sucata', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:repairItem'][] = [];
    const unsubscribe = gameBus.on('cmd:repairItem', (payload) => {
      commands.push(payload);
    });
    const base = makeInventoryState();
    const damagedWeapon = { ...makeItem('ui-weapon', 'weapon_smg'), durability: 27 };
    // P6.4: SMG (value 320, max 240) a 27/240: fração faltante 0.8875 ⇒
    // créditos 391 CR e sucata 6× pela curva convexa P5.10.
    const costs = getRepairCosts(damagedWeapon, ITEM_DEFS.weapon_smg);
    expect(costs?.creditsCost).toBe(391);
    expect(costs?.scrapCost).toBe(6);
    const state = makeInventoryState({
      loadout: {
        ...base.loadout,
        weapon: damagedWeapon,
        weapons: [damagedWeapon, null],
        activeIndex: 0,
      },
      credits: 500,
      stash: makeGrid(12, 8, [
        { instance: makeItem('rep-scrap-1', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('rep-scrap-2', 'loot_scrap'), x: 1, y: 0 },
        { instance: makeItem('rep-scrap-3', 'loot_scrap'), x: 2, y: 0 },
        { instance: makeItem('rep-scrap-4', 'loot_scrap'), x: 3, y: 0 },
        { instance: makeItem('rep-scrap-5', 'loot_scrap'), x: 4, y: 0 },
        { instance: makeItem('rep-scrap-6', 'loot_scrap'), x: 5, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });

    render(<BaseOverlay state={state} seed={null} />);
    expect(await screen.findByText('27/240 · 11%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();
    expect(screen.queryByText('REPARO // ABRIGO')).toBeNull();

    const creditsButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com créditos (391 CR)',
    }) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com sucata (6× Sucata)',
    }) as HTMLButtonElement;
    expect(creditsButton.disabled).toBe(false);
    expect(scrapButton.disabled).toBe(false);
    await user.click(creditsButton);
    await user.click(scrapButton);
    expect(commands).toEqual([
      { instanceId: 'ui-weapon', payment: 'credits' },
      { instanceId: 'ui-weapon', payment: 'scrap' },
    ]);
    unsubscribe();
  });

  it('mantém REPARAR desabilitado com durabilidade cheia', async () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    const creditsButton = (await screen.findByRole('button', {
      name: 'Reparar SMG 9mm com créditos (0 CR)',
    })) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com sucata (0× Sucata)',
    }) as HTMLButtonElement;
    expect(creditsButton.disabled).toBe(true);
    expect(scrapButton.disabled).toBe(true);
    expect(screen.getByText('DURABILIDADE NO MÁXIMO')).toBeTruthy();
  });
});

describe('BaseOverlay — Bancada (WP1.3)', () => {
  it('exibe 17 receitas da tabela canônica com nota curta de recursos', () => {
    render(<BaseOverlay state={makeInventoryState()} initialPanel="craft" />);
    expect(screen.getByRole('region', { name: 'Bancada' })).toBeTruthy();
    expect(screen.getByText(/RECURSOS: STASH \+ MOCHILA/)).toBeTruthy();
    expect(screen.getByText('Granada', { exact: false })).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Fabricar / })).toHaveLength(17);
    // Cabeçalho duplicado removido.
    expect(document.body.textContent).not.toContain('BANCADA // FABRICAÇÃO BÁSICA');
  });

  it('FABRICAR desabilitado sem recursos', () => {
    render(<BaseOverlay state={makeInventoryState()} initialPanel="craft" />);
    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('FALTAM 1× Sucata');
    const recipeItem = button.closest('li');
    expect(recipeItem).not.toBeNull();
    expect(within(recipeItem as HTMLElement).getByText('1/2 Sucata')).toBeTruthy();
    expect(document.body.textContent).not.toContain('FALTAM');
  });

  it('FABRICAR habilitado publica cmd:craftItem com o recipeId', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:craftItem'][] = [];
    const unsubscribe = gameBus.on('cmd:craftItem', (payload) => {
      commands.push(payload);
    });
    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('craft-scrap-1', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('craft-scrap-2', 'loot_scrap'), x: 1, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} initialPanel="craft" />);
    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(commands).toEqual([{ recipeId: 'craft_ammo_9mm' }]);
    unsubscribe();
  });

  it('P5.3/P5.9: 17 receitas incluem Mini-Drone, Mochila de Expedição e Medkit Tático', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:craftItem'][] = [];
    const unsubscribe = gameBus.on('cmd:craftItem', (payload) => commands.push(payload));
    const materials: Array<{ instance: ReturnType<typeof makeItem>; x: number; y: number }> = [];
    const add = (defId: string, count: number, startY: number) => {
      for (let index = 0; index < count; index += 1) {
        materials.push({
          instance: makeItem(`p5-${defId}-${index}`, defId),
          x: index % 12,
          y: startY + Math.floor(index / 12) * 2,
        });
      }
    };
    add('loot_scrap', 12, 0);
    add('loot_electronics', 8, 2);
    add('loot_medsupplies', 4, 4);

    render(
      <BaseOverlay
        state={makeInventoryState({
          stash: makeGrid(12, 8, materials),
          backpack: makeGrid(8, 6, []),
          petUnlocked: false,
          baseWings: { unlocked: [1] },
        })}
        initialPanel="craft"
      />,
    );
    expect(screen.queryAllByRole('button', { name: /^Fabricar / })).toHaveLength(17);
    expect(screen.getByText("Mini-Drone 'Mula-01'")).toBeTruthy();
    expect(screen.getByText("Mini-Drone 'Mula-01' — Cofre Seguro 2×2")).toBeTruthy();
    expect(screen.getByText('Mochila de Expedição')).toBeTruthy();
    expect(screen.getByText('Medkit Tático')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName).toBe('svg');

    const drone = screen.getByRole('button', {
      name: "Fabricar Mini-Drone 'Mula-01' ×1",
    }) as HTMLButtonElement;
    expect(drone.disabled).toBe(false);
    expect(drone.textContent).toContain('FABRICAR');
    await user.click(drone);
    expect(commands).toEqual([{ recipeId: 'craft_pet_drone' }]);
    unsubscribe();
  });

  it('P5.4: a receita craft_pet_drone permanece visível com Pet bloqueado', () => {
    render(
      <BaseOverlay state={makeInventoryState({ petUnlocked: false })} initialPanel="craft" />,
    );
    expect(
      screen.getByRole('button', { name: "Fabricar Mini-Drone 'Mula-01' ×1" }),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain('COFRE DO PET BLOQUEADO');
  });

  it('P2.1: receitas de calibres e coronhas na Bancada', () => {
    render(<BaseOverlay state={makeInventoryState()} initialPanel="craft" />);
    for (const name of [
      'Fabricar Munição 5.56 ×30', 'Fabricar Munição 7.62 ×20',
      'Fabricar Munição 40mm ×3', 'Fabricar Coronha Leve ×1',
      'Fabricar Coronha Pesada ×1',
    ]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });
});

describe('BaseOverlay — Comerciante (WP0.4/P2.1)', () => {
  it('exibe catálogo e venda; compra desabilitada sem saldo', () => {
    render(<BaseOverlay state={makeInventoryState({ credits: 0 })} initialPanel="trader" />);
    expect(screen.getByText('CATÁLOGO DO COMERCIANTE')).toBeTruthy();
    expect(screen.getByText('37 OFERTAS')).toBeTruthy();
    expect(screen.getByText('Máscara de Gás')).toBeTruthy();
    expect(screen.getByText('VENDER ITENS')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).not.toContain('BALCÃO DE TROCA');
    expect(document.body.textContent).not.toContain('RECOMPRA');
  });

  it('VENDER publica cmd:sellItem com instância e origem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellItem'][] = [];
    const unsubscribe = gameBus.on('cmd:sellItem', (payload) => {
      commands.push(payload);
    });
    const state = makeInventoryState({
      stash: makeGrid(12, 8, [{ instance: makeItem('sell-scrap', 'loot_scrap'), x: 0, y: 0 }]),
    });
    render(<BaseOverlay state={state} initialPanel="trader" />);
    await user.click(screen.getByRole('button', { name: 'Vender Sucata ×1 da stash' }));
    expect(commands).toEqual([{ instanceId: 'sell-scrap', from: 'stash' }]);
    unsubscribe();
  });

  it('VENDER TODO LOOT publica all e sinaliza o cartão-chave preservado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsubscribe = gameBus.on('cmd:sellAllLoot', (payload) => commands.push(payload));
    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('loot-scrap', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('loot-key', 'item_keycard'), x: 2, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} initialPanel="trader" />);
    expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'VENDER TODO LOOT' }));
    expect(commands).toEqual([{ from: 'all' }]);
    unsubscribe();
  });
});

describe('BaseOverlay — Seletor de destino (WP2.3)', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  function renderWith(progress = createDefaultBiomeProgress(), credits = 500) {
    render(
      <BaseOverlay
        state={makeInventoryState({ credits, biomeProgress: progress })}
        initialPanel="raid"
      />,
    );
    return screen.getByRole('radiogroup', { name: 'Destino da incursão' });
  }

  it('mostra um card por bioma com perigo, hazards, loot e condição', () => {
    renderWith();
    for (const name of [
      'Complexo Industrial', 'Shopping Soterrado',
      'Metrô / Túneis Alagados', 'Laboratórios de Contenção',
    ]) {
      expect(screen.getByRole('radio', { name: `Selecionar ${name}` })).toBeTruthy();
    }
    expect(document.body.textContent).toContain('NÍVEL 1 · Baixo');
    expect(document.body.textContent).toContain('NÍVEL 4 · Extremo');
    expect(document.body.textContent).toContain('ÁGUA ELETRIFICADA');
    expect(document.body.textContent).toContain('GÁS TÓXICO');
    expect(document.body.textContent).toContain('DESTINO DA INCURSÃO');
    expect(document.body.textContent).not.toContain('// SELETOR DE SETOR');
    expect(document.body.textContent).toContain('SETORES 1/4 · EXTRAÇÕES 0');
  });

  it('bloqueia mall/metro/labs com condições e custo visível', () => {
    renderWith();
    const radio = (name: string) =>
      screen.getByRole('radio', { name: `Selecionar ${name}` }) as HTMLButtonElement;
    expect(radio('Complexo Industrial').disabled).toBe(false);
    expect(radio('Shopping Soterrado').disabled).toBe(true);
    expect(radio('Metrô / Túneis Alagados').disabled).toBe(true);
    expect(radio('Laboratórios de Contenção').disabled).toBe(true);
    for (const text of [
      'LIVRE DESDE O INÍCIO', 'Extraia 3×', 'Extraia 7×', 'Extraia 12×',
      '1800 CR', '4200 CR', '8500 CR',
    ]) {
      expect(document.body.textContent).toContain(text);
    }
  });

  it('seleciona um destino desbloqueado e emite cmd:startRun { biome }', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => commands.push(payload));
    renderWith({ extractions: 1, unlocked: ['industrial', 'mall'] });
    const mall = screen.getByRole('radio', { name: 'Selecionar Shopping Soterrado' });
    expect((mall as HTMLButtonElement).disabled).toBe(false);
    await user.click(mall);
    expect(mall.getAttribute('aria-checked')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'mall' }]);
  });

  it('card bloqueado não pode ser selecionado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => commands.push(payload));
    renderWith();
    const labs = screen.getByRole('radio', { name: 'Selecionar Laboratórios de Contenção' });
    await user.click(labs);
    expect(labs.getAttribute('aria-checked')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'industrial' }]);
  });

  it('DESBLOQUEAR (CR) emite cmd:unlockBiome e desabilita sem saldo', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unlockBiome'][] = [];
    gameBus.on('cmd:unlockBiome', (payload) => commands.push(payload));
    renderWith(createDefaultBiomeProgress(), 2000);
    const mall = screen.getByRole('button', {
      name: 'Desbloquear Shopping Soterrado por 1800 CR',
    }) as HTMLButtonElement;
    const metro = screen.getByRole('button', {
      name: 'Desbloquear Metrô / Túneis Alagados por 4200 CR',
    }) as HTMLButtonElement;
    expect(mall.disabled).toBe(false);
    expect(metro.disabled).toBe(true);
    await user.click(mall);
    expect(commands).toEqual([{ biome: 'mall' }]);
  });

  it('estado publicado libera o card sem recarregar a página', () => {
    renderWith({ extractions: 0, unlocked: ['industrial', 'mall'] }, 500);
    const mall = screen.getByRole('radio', {
      name: 'Selecionar Shopping Soterrado',
    }) as HTMLButtonElement;
    expect(mall.disabled).toBe(false);
    expect(screen.queryByRole('button', {
      name: 'Desbloquear Shopping Soterrado por 1800 CR',
    })).toBeNull();
    expect(document.body.textContent).toContain('SETORES 2/4 · EXTRAÇÕES 0');
  });

  it('?test=1 e ?biome=metro liberam os cards e pré-selecionam', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => commands.push(payload));
    window.history.replaceState({}, '', '/?test=1&biome=metro');
    renderWith();
    expect(document.body.textContent).toContain('MODO TESTE · LIVRE');
    const labs = screen.getByRole('radio', {
      name: 'Selecionar Laboratórios de Contenção',
    }) as HTMLButtonElement;
    expect(labs.disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'metro' }]);
  });
});

/* -------------------------------------------------------------------------- */
/* Pet — visível quando liberado, 100% oculto quando bloqueado                 */
/* -------------------------------------------------------------------------- */

describe('BaseOverlay — cofre do Pet (WP1.4)', () => {
  it('exibe mini-grade, contador e ícone/fallback no abrigo quando liberado', () => {
    render(<BaseOverlay state={makeInventoryState({ petUnlocked: true })} />);
    const panel = screen.getByRole('region', { name: 'Cofre pet (seguro)' });
    expect(panel.textContent).toContain('COFRE PET');
    expect(panel.textContent).toContain('SEGURO');
    expect(panel.textContent).toContain('0/4');
    expect(panel.getAttribute('title')).toContain('NÃO CONTA NO PESO');
    expect(document.body.textContent).not.toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).not.toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).not.toContain('CÉLULAS');
    expect(screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName).toBe('svg');
  });

  it('GUARDAR NO PET publica cmd:moveSafeItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => commands.push(payload));
    render(<BaseOverlay state={makeInventoryState({ petUnlocked: true })} />);
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    await user.click(screen.getByRole('button', { name: 'GUARDAR NO PET' }));
    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-scrap' }]);
  });

  it('false/ausente: nenhum texto, badge ou botão de Cofre Pet no stash', () => {
    for (const fixture of [
      makeInventoryState({ petUnlocked: false }),
      makeInventoryState({ petUnlocked: undefined }),
    ]) {
      const view = render(<BaseOverlay state={fixture} initialPanel="stash" />);
      for (const text of [
        'COFRE PET', 'COFRE DO PET BLOQUEADO', 'COFRE PET BLOQUEADO',
        'PET_SAFE_LOCKED_REASON', 'PROTEGIDO NA MORTE', 'GUARDAR NO PET',
        'RETIRAR DO PET', 'COFRE SEGURO 2×2',
      ]) {
        expect(document.body.textContent, text).not.toContain(text);
      }
      expect(screen.queryByRole('img', { name: 'Cofre seguro do companion' })).toBeNull();
      expect(document.querySelector('[data-pet-locked]')).toBeNull();
      view.unmount();
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Construção / Ala Médica / Talentos / persistence                            */
/* -------------------------------------------------------------------------- */

describe('BaseOverlay — Construção da Base (WP3.1)', () => {
  it('mostra alas e custos e emite cmd:unlockBaseWing; sem SALDO duplicado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unlockBaseWing'][] = [];
    const unsubscribe = gameBus.on('cmd:unlockBaseWing', (payload) => commands.push(payload));
    render(<BaseOverlay state={expansionState()} initialPanel="expansion" />);

    expect(screen.getByRole('region', { name: 'Construção da Base' })).toBeTruthy();
    expect(document.body.textContent).toContain('CUSTO: 1200 CR + 10× Sucata + 3× Eletrônicos');
    expect(document.body.textContent).toContain('3200 CR + 12× Sucata + 8× Eletrônicos + 6× Suprimentos médicos');
    expect(document.body.textContent).toContain('−10% no custo de reparo e fabricação');
    expect(document.body.textContent).not.toContain('CONSTRUÇÃO // EXPANSÃO DA BASE');
    // SALDO aparece exatamente uma vez (badge do cabeçalho).
    expect(screen.getAllByText(/^SALDO /)).toHaveLength(1);

    const wing2 = screen.getByRole('button', { name: /Desbloquear ALA 2/ }) as HTMLButtonElement;
    const wing3 = screen.getByRole('button', { name: /Desbloquear ALA 3/ }) as HTMLButtonElement;
    expect(wing2.disabled).toBe(false);
    expect(wing3.disabled).toBe(false);
    await user.click(wing2);
    await user.click(wing3);
    expect(commands).toEqual([{ wing: 2 }, { wing: 3 }]);
    unsubscribe();
  });

  it('sem saldo/materiais os botões ficam desabilitados e mostram faltas', async () => {
    const commands: GameEventMap['cmd:unlockBaseWing'][] = [];
    const unsubscribe = gameBus.on('cmd:unlockBaseWing', (payload) => commands.push(payload));
    render(
      <BaseOverlay
        state={expansionState({ credits: 100, stash: makeGrid(12, 8, []) })}
        initialPanel="expansion"
      />,
    );
    const wing2 = screen.getByRole('button', { name: /Desbloquear ALA 2/ }) as HTMLButtonElement;
    expect(wing2.disabled).toBe(true);
    expect(document.body.textContent).toContain('faltam 1100 CR');
    expect(document.body.textContent).toContain('faltam 10× Sucata');
    fireEvent.click(wing2);
    expect(commands).toEqual([]);
    unsubscribe();
  });

  it('sem petUnlocked: nenhum card de upgrade do drone aparece', () => {
    render(
      <BaseOverlay
        state={expansionState({ petUnlocked: false, baseWings: { unlocked: [1, 2, 3] } })}
        initialPanel="expansion"
      />,
    );
    expect(document.querySelector('[data-drone-upgrade="true"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expandir cofre do drone para 3×2' })).toBeNull();
    for (const text of ['COFRE 2×2 → 3×2', 'ESPECIALISTA EM DRONES // COFRE SEGURO']) {
      expect(document.body.textContent).not.toContain(text);
    }
  });

  it('com petUnlocked: upgrade 3×2 exigindo Ala 3, emite cmd:upgradeDroneSafe', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:upgradeDroneSafe'][] = [];
    const unsubscribe = gameBus.on('cmd:upgradeDroneSafe', (payload) => commands.push(payload));

    const locked = render(
      <BaseOverlay
        state={expansionState({ petUnlocked: true, baseWings: { unlocked: [1] } })}
        initialPanel="expansion"
      />,
    );
    const lockedButton = screen.getByRole('button', {
      name: 'Expandir cofre do drone para 3×2',
    }) as HTMLButtonElement;
    expect(lockedButton.disabled).toBe(true);
    expect(document.body.textContent).toContain('REQUER ALA 3');
    locked.unmount();

    render(
      <BaseOverlay
        state={expansionState({
          petUnlocked: true,
          credits: 1000,
          baseWings: { unlocked: [1, 2, 3] },
          safeGrid: makeGrid(2, 2, []),
          stash: makeGrid(12, 8, [
            { instance: makeItem('e1', 'loot_electronics'), x: 0, y: 0 },
            { instance: makeItem('e2', 'loot_electronics'), x: 1, y: 0 },
            { instance: makeItem('e3', 'loot_electronics'), x: 2, y: 0 },
            { instance: makeItem('e4', 'loot_electronics'), x: 3, y: 0 },
          ]),
        })}
        initialPanel="expansion"
      />,
    );
    const button = screen.getByRole('button', {
      name: 'Expandir cofre do drone para 3×2',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(document.body.textContent).toContain('CUSTO: 900 CR + 4× Eletrônicos');
    await user.click(button);
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('cofre já expandido (3×2) mostra estado sem botão de upgrade', () => {
    render(
      <BaseOverlay
        state={expansionState({
          petUnlocked: true,
          baseWings: { unlocked: [1, 2, 3] },
          safeGrid: makeGrid(3, 2, []),
        })}
        initialPanel="expansion"
      />,
    );
    expect(document.body.textContent).toContain('COFRE EXPANDIDO (3×2)');
    expect(screen.queryByRole('button', { name: 'Expandir cofre do drone para 3×2' })).toBeNull();
  });
});

describe('BaseOverlay — Ala Médica (WP3.1)', () => {
  it('sem cabeçalho duplicado, cura e compra dos buffs', async () => {
    const user = userEvent.setup();
    const heals: GameEventMap['cmd:medicHeal'][] = [];
    const buffs: GameEventMap['cmd:buyPreRaidBuff'][] = [];
    const unsubscribe = gameBus.on('cmd:medicHeal', (payload) => heals.push(payload));
    const unsubscribeBuff = gameBus.on('cmd:buyPreRaidBuff', (payload) => buffs.push(payload));

    render(
      <BaseOverlay
        state={expansionState({ credits: 400, baseWings: { unlocked: [1, 2, 3] }, preRaidBuff: null })}
        initialPanel="infirmary"
      />,
    );
    expect(screen.getByRole('region', { name: 'Ala Médica' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Retrato do médico' })).toBeTruthy();
    expect(document.body.textContent).toContain('SEM BUFF ATIVO');
    expect(document.body.textContent).toContain('250 CR');
    expect(document.body.textContent).not.toContain('MÉDICO // ALA MÉDICA');

    await user.click(screen.getByRole('button', { name: 'ATENDIMENTO MÉDICO' }));
    await user.click(screen.getByRole('button', { name: 'Comprar +15 HP MÁXIMO' }));
    await user.click(screen.getByRole('button', { name: 'Comprar +10% RESISTÊNCIA' }));
    expect(heals).toEqual([undefined]);
    expect(buffs).toEqual([{ kind: 'max_hp' }, { kind: 'resistance' }]);
    unsubscribe();
    unsubscribeBuff();
  });

  it('com buff ativo ou Ala 3 bloqueada, ações ficam desabilitadas', () => {
    const first = render(
      <BaseOverlay
        state={expansionState({
          credits: 400,
          baseWings: { unlocked: [1, 2, 3] },
          preRaidBuff: { kind: 'resistance' },
        })}
        initialPanel="infirmary"
      />,
    );
    expect(document.body.textContent).toContain('ATIVO: +10% RESISTÊNCIA');
    expect((screen.getByRole('button', { name: 'Comprar +15 HP MÁXIMO' }) as HTMLButtonElement).disabled).toBe(true);
    first.unmount();

    render(
      <BaseOverlay
        state={expansionState({ credits: 400, baseWings: { unlocked: [1] } })}
        initialPanel="infirmary"
      />,
    );
    expect(document.body.textContent).toContain('ALA 3 BLOQUEADA');
    expect(document.body.textContent).toContain('[E] TERMINAL DA BASE');
    expect(document.body.textContent).toContain(
      '(3200 CR + 12× Sucata + 8× Eletrônicos + 6× Suprimentos médicos)',
    );
    expect(document.body.textContent).not.toContain('900 CR + 2×');
    expect((screen.getByRole('button', { name: 'ATENDIMENTO MÉDICO' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('BaseOverlay — Árvore de Talentos (WP3.2)', () => {
  it('ui:skillTree abre o modal; ALOCAR emite comando e FECHAR encerra', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:allocateSkill'][] = [];
    const unsubscribe = gameBus.on('cmd:allocateSkill', (payload) => commands.push(payload));
    render(<BaseOverlay state={makeInventoryState({ credits: 500 })} />);

    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();

    act(() => gameBus.publishSkillTreeOpen(true));
    const talentDialog = screen.getByRole('dialog', { name: 'Árvore de Talentos' });
    expect(gameBus.getSkillTreeOpen()).toBe(true);
    expect(talentDialog.textContent).toContain('NÍVEL 01');
    expect(talentDialog.textContent).toContain('PONTOS 1');

    await user.click(screen.getByRole('button', { name: 'ALOCAR Recarga Tática' }));
    expect(commands).toEqual([{ nodeId: 'combat_reload' }]);

    await user.click(within(talentDialog).getByRole('button', { name: 'FECHAR' }));
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();
    expect(gameBus.getSkillTreeOpen()).toBe(false);
    unsubscribe();
  });

  it('Esc fecha a Árvore de Talentos primeiro e depois publica cmd:closeUi', () => {
    const commands: GameEventMap['cmd:closeUi'][] = [];
    const unsubscribe = gameBus.on('cmd:closeUi', (payload) => commands.push(payload));
    render(<BaseOverlay state={makeInventoryState()} />);

    act(() => gameBus.publishSkillTreeOpen(true));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Árvore de Talentos' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();
    expect(commands).toEqual([]);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Abrigo' }), { key: 'Escape' });
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });
});

describe('BaseOverlay — F1 equipar armas nos dois slots e persistir', () => {
  it('persiste slots 1 e 2 com mods/durabilidade antes do restart da raid', async () => {
    const user = userEvent.setup();
    const storage = new MemoryStorage();
    const saves = new SaveSystem({ storage, bus: gameBus, now: fixedNow });
    const sniper: ItemInstance = {
      instanceId: 'ui-base-sniper',
      defId: 'weapon_sniper',
      quantity: 1,
      durability: 44,
      mods: {
        stock: {
          instanceId: 'ui-base-mod-stock',
          defId: 'mod_stock_light',
          quantity: 1,
        },
      },
    };
    const rifle: ItemInstance = {
      instanceId: 'ui-base-rifle',
      defId: 'weapon_rifle',
      quantity: 1,
      durability: 41,
    };
    const initial = makeSave({
      stash: makeGrid(12, 8, [
        { instance: sniper, x: 0, y: 0 },
        { instance: rifle, x: 6, y: 0 },
      ]),
      backpack: makeGrid(5, 4, []),
      loadout: {
        weapons: [makeItem('ui-base-old-smg', 'weapon_smg'), makeItem('ui-base-old-pistol', 'weapon_pistol')],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ui-base-bag', 'equip_backpack_small'),
        },
      },
    });
    const inventory = new InventorySystem({
      bus: gameBus,
      initialSave: initial,
      saveSink: saves,
      now: fixedNow,
    });
    render(<BaseOverlay seed={1} />);
    const stash = () => screen.getByRole('group', { name: /^STASH/ });

    await user.click(within(stash()).getByRole('button', { name: /^Rifle Sniper 7.62, ARMA/ }));
    await user.click(screen.getByRole('button', { name: 'Equipar no slot 1 do loadout' }));
    await user.click(within(stash()).getByRole('button', { name: /^Rifle de Assalto 7.62, ARMA/ }));
    await user.click(screen.getByRole('button', { name: 'Equipar no slot 2 do loadout' }));

    expect(inventory.getWeaponSlots().map((weapon) => weapon?.instanceId)).toEqual([
      'ui-base-sniper',
      'ui-base-rifle',
    ]);

    inventory.saveNow();
    inventory.dispose();
    saves.dispose();

    const loaded = new SaveSystem({ storage, bus: gameBus, now: fixedNow }).load();
    const reloaded = new InventorySystem({
      bus: gameBus,
      initialSave: loaded,
      saveSink: null,
      now: fixedNow,
    });
    const [slot0, slot1] = reloaded.getWeaponSlots();
    expect(slot0).toMatchObject({ instanceId: 'ui-base-sniper', defId: 'weapon_sniper', durability: 44 });
    expect(slot0?.mods?.stock?.defId).toBe('mod_stock_light');
    expect(slot1).toMatchObject({ instanceId: 'ui-base-rifle', defId: 'weapon_rifle', durability: 41 });
    expect(reloaded.getActiveWeaponSlot()).toBe(1);
  });
});

describe('BaseOverlay — Quick-Stack no Abrigo (WP3.1)', () => {
  it('botão da Mochila reflete pares e emite cmd:quickStack', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:quickStack'][] = [];
    const unsubscribe = gameBus.on('cmd:quickStack', (payload) => commands.push(payload));

    const noPair = render(
      <BaseOverlay
        state={makeInventoryState({
          stash: makeGrid(12, 8, [{ instance: makeItem('s-med', 'item_medkit'), x: 0, y: 0 }]),
          backpack: makeGrid(8, 6, [{ instance: makeItem('b-scrap', 'loot_scrap'), x: 0, y: 0 }]),
        })}
      />,
    );
    expect((screen.getByRole('button', { name: /Quick-Stack mochila/ }) as HTMLButtonElement).disabled).toBe(true);
    noPair.unmount();

    render(
      <BaseOverlay
        state={makeInventoryState({
          stash: makeGrid(12, 8, [{ instance: makeItem('s-ammo', 'ammo_9mm', 60), x: 0, y: 0 }]),
          backpack: makeGrid(8, 6, [{ instance: makeItem('b-ammo', 'ammo_9mm', 40), x: 0, y: 0 }]),
        })}
      />,
    );
    const button = screen.getByRole('button', { name: /Quick-Stack mochila/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });
});
