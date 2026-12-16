import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import { SaveSystem, type StorageLike } from '../../src/game/systems/SaveSystem';
import { createDefaultBiomeProgress } from '../../src/shared/biomes';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { ItemInstance } from '../../src/shared/items';
import type { InventoryUiState } from '../../src/shared/state';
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
 * `withMedkit` simula um medkit já guardado (o grant então não entrega um).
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

const NO_AMMO_TOOLTIP =
  'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet)';
const EMPTY_GRANT_TOOLTIP =
  'Grant vazio: há arma ou munição em alguma grade (loadout, mochila, cinto, stash ou cofre do Pet); nada a repor.';

function ShelterHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir abrigo
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Sair do abrigo
      </button>
      {open ? <BaseOverlay state={makeInventoryState()} seed={42} /> : null}
    </>
  );
}

describe('BaseOverlay — abrigo (T1/T3)', () => {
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

    // fireEvent não rouba o foco: o botão externo só desmonta o overlay.
    fireEvent.click(screen.getByRole('button', { name: 'Sair do abrigo' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('preserva os rótulos ARIA existentes (seed, revision, severidade)', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={42} />);
    const dialog = screen.getByRole('dialog', { name: 'Abrigo' });

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.textContent).toContain('SEED 0x0000002A');
    expect(document.body.textContent).toContain('REV 007');
    expect(document.body.textContent).toContain('ABRIGO // REARMAR E RETORNAR');
  });

  it('ENTRAR NA INCURSÃO publica cmd:startRun', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => {
      commands.push(payload);
    });

    render(<BaseOverlay state={makeInventoryState()} seed={42} />);
    await user.click(
      screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }),
    );

    expect(commands).toEqual([{ biome: 'industrial' }]);
  });

  it('EQUIPAMENTO BÁSICO publica cmd:requestBasicKit quando há grant', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:requestBasicKit'][] = [];
    const unsubscribe = gameBus.on('cmd:requestBasicKit', (payload) => {
      commands.push(payload);
    });

    // Regra estrita (P5.1): o fixture padrão tem SMG e munição em várias grades,
    // então usamos um inventário sem arma e sem munição em nenhuma delas.
    render(<BaseOverlay state={makeKitEligibleState()} seed={null} />);
    const button = screen.getByRole('button', {
      name: 'EQUIPAMENTO BÁSICO',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    await user.click(button);

    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('munição no cinto conta na reserva e desabilita o kit básico', () => {
    const state = makeKitEligibleState();
    render(
      <BaseOverlay
        state={{
          ...state,
          belt: {
            slots: 3,
            grid: makeGrid(3, 1, [
              { instance: makeItem('kit-belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 },
            ]),
          },
        }}
        seed={null}
      />,
    );
    const button = screen.getByRole('button', {
      name: 'EQUIPAMENTO BÁSICO',
    }) as HTMLButtonElement;

    // Desarmado, mas 12× 9mm no cinto ⇒ grant vazio.
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(EMPTY_GRANT_TOOLTIP);
  });
});

describe('BaseOverlay — EQUIPAMENTO BÁSICO (regra estrita P5.1)', () => {
  function kitButton(): HTMLButtonElement {
    return screen.getByRole('button', {
      name: 'EQUIPAMENTO BÁSICO',
    }) as HTMLButtonElement;
  }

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

  it('desabilitado quando há arma na stash', () => {
    const state = makeKitEligibleState();
    render(
      <BaseOverlay
        state={{
          ...state,
          stash: makeGrid(12, 8, [
            { instance: makeItem('kit-stash-pistol', 'weapon_pistol'), x: 0, y: 0 },
          ]),
        }}
        seed={null}
      />,
    );

    expect(kitButton().disabled).toBe(true);
    expect(kitButton().title).toBe(EMPTY_GRANT_TOOLTIP);
  });

  it('desabilitado quando há munição na mochila', () => {
    const state = makeKitEligibleState();
    render(
      <BaseOverlay
        state={{
          ...state,
          backpack: makeGrid(8, 6, [
            { instance: makeItem('kit-bag-ammo', 'ammo_9mm', 30), x: 0, y: 0 },
          ]),
        }}
        seed={null}
      />,
    );

    expect(kitButton().disabled).toBe(true);
    expect(kitButton().title).toBe(EMPTY_GRANT_TOOLTIP);
  });

  it('desabilitado quando há munição na stash', () => {
    const state = makeKitEligibleState();
    render(
      <BaseOverlay
        state={{
          ...state,
          stash: makeGrid(12, 8, [
            { instance: makeItem('kit-stash-ammo', 'ammo_9mm', 60), x: 0, y: 0 },
          ]),
        }}
        seed={null}
      />,
    );

    expect(kitButton().disabled).toBe(true);
    expect(kitButton().title).toBe(EMPTY_GRANT_TOOLTIP);
  });

  it('desabilitado quando há munição no cofre do Pet', () => {
    const state = makeKitEligibleState();
    render(
      <BaseOverlay
        state={{
          ...state,
          safeGrid: makeGrid(2, 2, [
            { instance: makeItem('kit-safe-ammo', 'ammo_12g', 8), x: 0, y: 0 },
          ]),
        }}
        seed={null}
      />,
    );

    expect(kitButton().disabled).toBe(true);
    expect(kitButton().title).toBe(EMPTY_GRANT_TOOLTIP);
  });

  it('sem inventário mantém o botão liberado com aviso de validação do backend', () => {
    render(<BaseOverlay state={null} seed={null} />);

    expect(kitButton().disabled).toBe(false);
    expect(kitButton().title).toBe(
      'Inventário indisponível: botão liberado; o backend valida o grant e responde com toast.',
    );
  });
});

describe('BaseOverlay — REPARAR (WP2.1)', () => {
  it('mostra durabilidade e reparo no detalhe do Abrigo e emite cmd:repairItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:repairItem'][] = [];
    const unsubscribe = gameBus.on('cmd:repairItem', (payload) => {
      commands.push(payload);
    });
    const base = makeInventoryState();
    const damagedWeapon = {
      ...makeItem('ui-weapon', 'weapon_smg'),
      durability: 50,
    };
    const state = makeInventoryState({
      loadout: {
        ...base.loadout,
        weapon: damagedWeapon,
        weapons: [damagedWeapon, null],
        activeIndex: 0,
      },
      credits: 200,
      stash: makeGrid(12, 8, [
        { instance: makeItem('rep-scrap-1', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('rep-scrap-2', 'loot_scrap'), x: 1, y: 0 },
        { instance: makeItem('rep-scrap-3', 'loot_scrap'), x: 2, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });

    render(<BaseOverlay state={state} seed={null} />);

    expect(await screen.findByText('50/300 · 17%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();
    expect(screen.getByText('REPARO // ABRIGO')).toBeTruthy();

    const creditsButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com créditos (160 CR)',
    }) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com sucata (4× Sucata)',
    }) as HTMLButtonElement;
    // 200 CR cobre os 160 CR; há só 3 sucatas na Stash+Mochila para custo 4.
    expect(creditsButton.disabled).toBe(false);
    expect(scrapButton.disabled).toBe(true);

    await user.click(creditsButton);
    expect(commands).toEqual([{ instanceId: 'ui-weapon', payment: 'credits' }]);
    unsubscribe();
  });

  it('mantém REPARAR desabilitado quando o item está com durabilidade cheia', async () => {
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
  it('abre a aba BANCADA com as receitas da tabela canônica', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(screen.queryByRole('tab', { name: 'BANCADA' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'LOADOUT & STASH' }).getAttribute('aria-selected')).toBe('true');

    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    expect(screen.getByRole('tab', { name: 'BANCADA' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Bancada' })).toBeTruthy();
    expect(screen.getByText(/RECURSOS: STASH \+ MOCHILA/)).toBeTruthy();
    expect(screen.getByText('Granada', { exact: false })).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Fabricar / })).toHaveLength(14);
  });

  it('FABRICAR desabilitado sem recursos (1 sucata no fixture)', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    // O fixture padrão tem 1× sucata na mochila; 9mm exige 2.
    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('FALTAM 1× Sucata')).toBeTruthy();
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
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);

    expect(commands).toEqual([{ recipeId: 'craft_ammo_9mm' }]);
    unsubscribe();
  });
});

describe('BaseOverlay — economia (WP0.4)', () => {
  it('exibe o saldo de CR permanentemente no cabeçalho', () => {
    render(<BaseOverlay state={makeInventoryState({ credits: 1234 })} seed={null} />);

    expect(screen.getByText('SALDO 1234 CR')).toBeTruthy();
  });

  it('alterna entre LOADOUT & STASH e COMERCIANTE', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(screen.getAllByText('OPERADOR').length).toBeGreaterThan(0);
    expect(screen.queryByText('CATÁLOGO DO COMERCIANTE')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByRole('tab', { name: 'COMERCIANTE' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('CATÁLOGO DO COMERCIANTE')).toBeTruthy();
    expect(screen.queryAllByText('OPERADOR')).toHaveLength(0);

    await user.click(screen.getByRole('tab', { name: 'LOADOUT & STASH' }));

    expect(screen.getAllByText('OPERADOR').length).toBeGreaterThan(0);
    expect(screen.queryByText('CATÁLOGO DO COMERCIANTE')).toBeNull();
  });

  it('desabilita COMPRAR sem saldo', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState({ credits: 0 })} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    const buy = screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
  });

  it('VENDER publica cmd:sellItem com instância e origem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellItem'][] = [];
    const unsubscribe = gameBus.on('cmd:sellItem', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('sell-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));
    await user.click(
      screen.getByRole('button', { name: 'Vender Sucata ×1 da stash' }),
    );

    expect(commands).toEqual([{ instanceId: 'sell-scrap', from: 'stash' }]);
    unsubscribe();
  });

  it('VENDER TODO LOOT publica both e sinaliza que o keycard é preservado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsubscribe = gameBus.on('cmd:sellAllLoot', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('loot-scrap', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('loot-key', 'item_keycard'), x: 2, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'VENDER TODO LOOT' }));

    expect(commands).toEqual([{ from: 'both' }]);
    unsubscribe();
  });
});

describe('BaseOverlay — cofre do Pet (WP1.4)', () => {
  it('exibe a mini-grade segura no abrigo com contador de células', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(document.body.textContent).toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).toContain('0/4 CÉLULAS');
    expect(document.body.textContent).toContain('2×2 · 0/4 CÉLULAS');
    expect(
      screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName,
    ).toBe('svg');
  });

  it('GUARDAR NO PET no abrigo publica cmd:moveSafeItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => {
      commands.push(payload);
    });

    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    await user.click(screen.getByRole('button', { name: 'GUARDAR NO PET' }));

    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-scrap' }]);
  });
});


describe('BaseOverlay — P2.1 tiers, capacete e novas receitas', () => {
  it('mostra o slot vazio CAPACETE na faixa de equipamento', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    expect(screen.getByRole('button', { name: 'CAPACETE: vazio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^ARMADURA:/ })).toBeTruthy();
  });

  it('mostra o capacete equipado e aceita selecionar o slot', async () => {
    const user = userEvent.setup();
    const state = makeInventoryState();
    const withHelmet = {
      ...state,
      loadout: {
        ...state.loadout,
        equipment: {
          ...state.loadout.equipment!,
          helmet: makeItem('ui-helmet', 'equip_helmet_tactical'),
        },
      },
    };
    render(<BaseOverlay state={withHelmet} seed={null} />);

    expect(
      screen.getByRole('button', { name: /^CAPACETE: Capacete Tático/ }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^CAPACETE: Capacete Tático/ }));
    expect(screen.getByRole('button', { name: 'DESEQUIPAR CAPACETE' })).toBeTruthy();
    expect(document.body.textContent).toContain('SLOT');
    expect(document.body.textContent).toContain('CAPACETE');
  });

  it('exibe receitas P2.1 de calibres e coronhas na Bancada', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    expect(screen.getByRole('button', { name: 'Fabricar Munição 5.56 ×30' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Munição 7.62 ×20' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Munição 40mm ×3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Coronha Leve ×1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Coronha Pesada ×1' })).toBeTruthy();
  });

  it('mostra o cabeçalho de ofertas P2.1 no comerciante', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByText('35 OFERTAS')).toBeTruthy();
    expect(screen.getByText('Máscara de Gás')).toBeTruthy();
  });
});

describe('BaseOverlay — HARD RESET temporário (2 cliques)', () => {
  it('fica visível no rodapé do Abrigo e só emite cmd:resetSave no 2º clique', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:resetSave'][] = [];
    const unsubscribe = gameBus.on('cmd:resetSave', (payload) => {
      commands.push(payload);
    });
    render(<BaseOverlay state={makeInventoryState()} seed={42} />);

    const button = screen.getByRole('button', { name: 'HARD RESET' });
    await user.click(button);
    expect(commands).toEqual([]);
    await user.click(
      screen.getByRole('button', { name: /Confirmar HARD RESET/i }),
    );

    expect(commands).toEqual([undefined]);
    unsubscribe();
  });
});

describe('BaseOverlay — F1 equipar armas novas nos dois slots e iniciar a run', () => {
  it('persiste slots 1 e 2 com mods/durabilidade antes do restart da raid', async () => {
    const user = userEvent.setup();
    const storage = new MemoryStorage();
    const saves = new SaveSystem({ storage, bus: gameBus, now: fixedNow });
    const sniper: ItemInstance = {
      instanceId: 'ui-base-sniper',
      defId: 'weapon_sniper',
      quantity: 1,
      durability: 64,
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
      loadout: {
        weapons: [
          makeItem('ui-base-old-smg', 'weapon_smg'),
          makeItem('ui-base-old-pistol', 'weapon_pistol'),
        ],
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

    await user.click(
      within(stash()).getByRole('button', { name: /^Rifle Sniper 7.62, ARMA/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Equipar no slot 1 do loadout' }));
    await user.click(
      within(stash()).getByRole('button', { name: /^Rifle de Assalto 7.62, ARMA/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Equipar no slot 2 do loadout' }));

    expect(inventory.getWeaponSlots().map((weapon) => weapon?.instanceId)).toEqual([
      'ui-base-sniper',
      'ui-base-rifle',
    ]);

    // Equivalente ao `restartRun`: flush síncrono antes de recriar a cena/raid.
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
    expect(slot0).toMatchObject({
      instanceId: 'ui-base-sniper',
      defId: 'weapon_sniper',
      durability: 64,
    });
    expect(slot0?.mods?.stock?.defId).toBe('mod_stock_light');
    expect(slot1).toMatchObject({
      instanceId: 'ui-base-rifle',
      defId: 'weapon_rifle',
      durability: 41,
    });
    expect(reloaded.getActiveWeaponSlot()).toBe(1);
  });
});

describe('BaseOverlay — seletor de destino (WP2.3)', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  function renderWith(progress = createDefaultBiomeProgress(), credits = 500) {
    const state = makeInventoryState({
      credits,
      biomeProgress: progress,
    });
    render(<BaseOverlay state={state} seed={null} />);
    return screen.getByRole('radiogroup', { name: 'Destino da incursão' });
  }

  it('mostra um card por bioma com perigo, hazards, loot e condição', () => {
    renderWith();

    for (const name of [
      'Complexo Industrial',
      'Shopping Soterrado',
      'Metrô / Túneis Alagados',
      'Laboratórios de Contenção',
    ]) {
      expect(screen.getByRole('radio', { name: `Selecionar ${name}` })).toBeTruthy();
    }

    expect(document.body.textContent).toContain('NÍVEL 1 · Baixo');
    expect(document.body.textContent).toContain('NÍVEL 4 · Extremo');
    expect(document.body.textContent).toContain('ÁGUA ELETRIFICADA');
    expect(document.body.textContent).toContain('GÁS TÓXICO');
    expect(document.body.textContent).toContain('LOOT:');
    expect(document.body.textContent).toContain('DESTINO DA INCURSÃO // SELETOR DE SETOR');
    expect(document.body.textContent).toContain('SETORES 1/4 · EXTRAÇÕES 0');
  });

  it('bloqueia mall/metro/labs com as condições 1×/2×/3× e custo visível', () => {
    renderWith();

    const industrial = screen.getByRole('radio', {
      name: 'Selecionar Complexo Industrial',
    }) as HTMLButtonElement;
    const mall = screen.getByRole('radio', {
      name: 'Selecionar Shopping Soterrado',
    }) as HTMLButtonElement;
    const metro = screen.getByRole('radio', {
      name: 'Selecionar Metrô / Túneis Alagados',
    }) as HTMLButtonElement;
    const labs = screen.getByRole('radio', {
      name: 'Selecionar Laboratórios de Contenção',
    }) as HTMLButtonElement;

    expect(industrial.disabled).toBe(false);
    expect(mall.disabled).toBe(true);
    expect(metro.disabled).toBe(true);
    expect(labs.disabled).toBe(true);

    expect(document.body.textContent).toContain('LIVRE DESDE O INÍCIO');
    expect(document.body.textContent).toContain('Extraia 1×');
    expect(document.body.textContent).toContain('Extraia 2×');
    expect(document.body.textContent).toContain('Extraia 3×');
    expect(document.body.textContent).toContain('500 CR');
    expect(document.body.textContent).toContain('1200 CR');
    expect(document.body.textContent).toContain('2500 CR');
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
    const labs = screen.getByRole('radio', {
      name: 'Selecionar Laboratórios de Contenção',
    });
    await user.click(labs);
    expect(labs.getAttribute('aria-checked')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'industrial' }]);
  });

  it('DESBLOQUEAR (CR) emite cmd:unlockBiome e desabilita sem saldo', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unlockBiome'][] = [];
    gameBus.on('cmd:unlockBiome', (payload) => commands.push(payload));

    renderWith(createDefaultBiomeProgress(), 1000);

    const mall = screen.getByRole('button', {
      name: 'Desbloquear Shopping Soterrado por 500 CR',
    }) as HTMLButtonElement;
    const metro = screen.getByRole('button', {
      name: 'Desbloquear Metrô / Túneis Alagados por 1200 CR',
    }) as HTMLButtonElement;
    expect(mall.disabled).toBe(false);
    expect(metro.disabled).toBe(true);

    await user.click(mall);
    expect(commands).toEqual([{ biome: 'mall' }]);
  });

  it('estado publicado após desbloqueio libera o card sem recarregar a página', () => {
    renderWith({ extractions: 0, unlocked: ['industrial', 'mall'] }, 500);

    const mall = screen.getByRole('radio', {
      name: 'Selecionar Shopping Soterrado',
    }) as HTMLButtonElement;
    expect(mall.disabled).toBe(false);
    expect(screen.queryByRole('button', {
      name: 'Desbloquear Shopping Soterrado por 500 CR',
    })).toBeNull();
    expect(document.body.textContent).toContain('SETORES 2/4 · EXTRAÇÕES 0');
  });

  it('?test=1 libera todos os cards e permite entrar em labs sem desbloqueio', async () => {
    window.history.replaceState({}, '', '/?test=1');
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => commands.push(payload));

    renderWith();

    const labs = screen.getByRole('radio', {
      name: 'Selecionar Laboratórios de Contenção',
    }) as HTMLButtonElement;
    expect(labs.disabled).toBe(false);
    expect(document.body.textContent).toContain('MODO TESTE · LIVRE');

    await user.click(labs);
    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'labs' }]);
  });

  it('?biome=metro pré-seleciona e libera os cards', async () => {
    window.history.replaceState({}, '', '/?biome=metro');
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => commands.push(payload));

    renderWith();
    expect(document.body.textContent).toContain('MODO TESTE · LIVRE');
    await user.click(screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }));
    expect(commands).toEqual([{ biome: 'metro' }]);
  });
});

describe('BaseOverlay — Árvore de Talentos (WP3.2)', () => {
  it('aba/botão TALENTOS abre o modal, ALOCAR emite comando e FECHAR encerra', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:allocateSkill'][] = [];
    const unsubscribe = gameBus.on('cmd:allocateSkill', (payload) =>
      commands.push(payload),
    );
    render(<BaseOverlay state={makeInventoryState({ credits: 500 })} seed={42} />);

    expect(document.body.textContent).toContain('NÍVEL 01 · 1 PT');
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'TALENTOS' }));
    expect(
      screen.getByRole('dialog', { name: 'Árvore de Talentos' }),
    ).toBeTruthy();
    expect(gameBus.getSkillTreeOpen()).toBe(true);

    await user.click(
      screen.getByRole('button', { name: 'ALOCAR Recarga Tática' }),
    );
    expect(commands).toEqual([{ nodeId: 'combat_reload' }]);

    await user.click(
      within(screen.getByRole('dialog', { name: 'Árvore de Talentos' })).getByRole(
        'button',
        { name: 'FECHAR' },
      ),
    );
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();
    expect(gameBus.getSkillTreeOpen()).toBe(false);
    unsubscribe();
  });

  it('evento ui:skillTree também abre o overlay (gancho future BaseScene [T])', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();

    act(() => {
      gameBus.publishSkillTreeOpen(true);
    });
    expect(
      screen.getByRole('dialog', { name: 'Árvore de Talentos' }),
    ).toBeTruthy();
  });
});

function expansionState(overrides: Parameters<typeof makeInventoryState>[0] = {}) {
  return makeInventoryState({
    credits: 1500,
    stash: makeGrid(12, 8, [
      { instance: makeItem('mat-scrap-1', 'loot_scrap'), x: 0, y: 0 },
      { instance: makeItem('mat-scrap-2', 'loot_scrap'), x: 1, y: 0 },
      { instance: makeItem('mat-scrap-3', 'loot_scrap'), x: 2, y: 0 },
      { instance: makeItem('mat-scrap-4', 'loot_scrap'), x: 3, y: 0 },
      { instance: makeItem('mat-elec-1', 'loot_electronics'), x: 0, y: 2 },
      { instance: makeItem('mat-elec-2', 'loot_electronics'), x: 1, y: 2 },
      { instance: makeItem('mat-med-1', 'loot_medsupplies'), x: 2, y: 2 },
      { instance: makeItem('mat-med-2', 'loot_medsupplies'), x: 3, y: 2 },
    ]),
    backpack: makeGrid(8, 6, []),
    baseWings: { unlocked: [1] },
    preRaidBuff: null,
    ...overrides,
  });
}

describe('BaseOverlay — Construção da Base (WP3.1)', () => {
  it('aba CONSTRUÇÃO mostra alas, custos e emite cmd:unlockBaseWing', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unlockBaseWing'][] = [];
    const unsubscribe = gameBus.on('cmd:unlockBaseWing', (payload) =>
      commands.push(payload),
    );
    render(<BaseOverlay state={expansionState()} seed={null} />);

    await user.click(screen.getByRole('tab', { name: 'CONSTRUÇÃO' }));
    expect(screen.getByRole('tab', { name: 'CONSTRUÇÃO' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Construção da Base' })).toBeTruthy();
    expect(document.body.textContent).toContain('CUSTO: 400 CR + 4× Sucata');
    expect(document.body.textContent).toContain(
      '900 CR + 2× Eletrônicos + 2× Suprimentos médicos',
    );
    expect(document.body.textContent).toContain('−10% no custo de reparo e fabricação');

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
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unlockBaseWing'][] = [];
    const unsubscribe = gameBus.on('cmd:unlockBaseWing', (payload) =>
      commands.push(payload),
    );
    render(
      <BaseOverlay
        state={expansionState({
          credits: 100,
          stash: makeGrid(12, 8, []),
        })}
        seed={null}
        initialPanel="expansion"
      />,
    );
    expect(screen.getByRole('tab', { name: 'CONSTRUÇÃO' }).getAttribute('aria-selected')).toBe('true');
    const wing2 = screen.getByRole('button', { name: /Desbloquear ALA 2/ }) as HTMLButtonElement;
    expect(wing2.disabled).toBe(true);
    expect(document.body.textContent).toContain('faltam 300 CR');
    expect(document.body.textContent).toContain('faltam 4× Sucata');
    await user.click(wing2);
    expect(commands).toEqual([]);
    unsubscribe();
  });

  it('upgrade do cofre 2×2 → 3×2 exige Ala 3 e emite cmd:upgradeDroneSafe', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:upgradeDroneSafe'][] = [];
    const unsubscribe = gameBus.on('cmd:upgradeDroneSafe', (payload) =>
      commands.push(payload),
    );

    const locked = render(
      <BaseOverlay state={expansionState()} seed={null} initialPanel="expansion" />,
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
          credits: 500,
          baseWings: { unlocked: [1, 2, 3] },
          safeGrid: makeGrid(2, 2, []),
          stash: makeGrid(12, 8, [
            { instance: makeItem('mat-elec-1', 'loot_electronics'), x: 0, y: 0 },
          ]),
        })}
        seed={null}
        initialPanel="expansion"
      />,
    );
    const button = screen.getByRole('button', {
      name: 'Expandir cofre do drone para 3×2',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(document.body.textContent).toContain('CUSTO: 150 CR + 1× Eletrônicos');
    await user.click(button);
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('cofre já expandido (3×2) mostra estado sem botão de upgrade', () => {
    render(
      <BaseOverlay
        state={expansionState({
          baseWings: { unlocked: [1, 2, 3] },
          safeGrid: makeGrid(3, 2, []),
        })}
        seed={null}
        initialPanel="expansion"
      />,
    );
    expect(document.body.textContent).toContain('COFRE EXPANDIDO (3×2)');
    expect(
      screen.queryByRole('button', { name: 'Expandir cofre do drone para 3×2' }),
    ).toBeNull();
  });
});

describe('BaseOverlay — Ala Médica (WP3.1)', () => {
  it('mostra fallback do retrato, emite cura e compra dos buffs', async () => {
    const user = userEvent.setup();
    const heals: GameEventMap['cmd:medicHeal'][] = [];
    const buffs: GameEventMap['cmd:buyPreRaidBuff'][] = [];
    const unsubscribe = gameBus.on('cmd:medicHeal', (payload) => heals.push(payload));
    const unsubscribeBuff = gameBus.on('cmd:buyPreRaidBuff', (payload) =>
      buffs.push(payload),
    );

    render(
      <BaseOverlay
        state={expansionState({
          credits: 400,
          baseWings: { unlocked: [1, 2, 3] },
          preRaidBuff: null,
        })}
        seed={null}
        initialPanel="infirmary"
      />,
    );

    expect(screen.getByRole('tab', { name: 'ALA MÉDICA' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Ala Médica' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Retrato do médico' })).toBeTruthy();
    expect(document.body.textContent).toContain('SEM BUFF ATIVO');
    expect(document.body.textContent).toContain('120 CR');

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
        seed={null}
        initialPanel="infirmary"
      />,
    );
    expect(document.body.textContent).toContain('ATIVO: +10% RESISTÊNCIA');
    expect(
      (screen.getByRole('button', { name: 'Comprar +15 HP MÁXIMO' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    first.unmount();

    render(
      <BaseOverlay
        state={expansionState({
          credits: 400,
          baseWings: { unlocked: [1] },
        })}
        seed={null}
        initialPanel="infirmary"
      />,
    );
    expect(document.body.textContent).toContain('ALA 3 BLOQUEADA');
    expect(
      (screen.getByRole('button', { name: 'ATENDIMENTO MÉDICO' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Comprar +15 HP MÁXIMO' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe('BaseOverlay — ui:basePanel, Esc e Quick-Stack (WP3.1)', () => {
  it('publishBasePanel troca a aba e o painel raid destaca o seletor', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    expect(screen.getByRole('tab', { name: 'LOADOUT & STASH' }).getAttribute('aria-selected')).toBe('true');

    act(() => {
      gameBus.publishBasePanel('trader');
    });
    expect(screen.getByRole('tab', { name: 'COMERCIANTE' }).getAttribute('aria-selected')).toBe('true');

    act(() => {
      gameBus.publishBasePanel('raid');
    });
    expect(screen.getByRole('tab', { name: 'LOADOUT & STASH' }).getAttribute('aria-selected')).toBe('true');
    expect(
      screen.getByRole('region', { name: 'Seletor de destino' }).getAttribute('data-raid-focus'),
    ).toBe('true');
  });

  it('Esc fecha a Árvore de Talentos primeiro e depois publica cmd:closeUi', () => {
    const commands: GameEventMap['cmd:closeUi'][] = [];
    const unsubscribe = gameBus.on('cmd:closeUi', (payload) => commands.push(payload));
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    act(() => {
      gameBus.publishSkillTreeOpen(true);
    });
    const talentDialog = screen.getByRole('dialog', { name: 'Árvore de Talentos' });
    fireEvent.keyDown(talentDialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Árvore de Talentos' })).toBeNull();
    expect(commands).toEqual([]);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Abrigo' }), {
      key: 'Escape',
    });
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });

  it('botão QUICK-STACK no cabeçalho da Mochila reflete pares e emite cmd:quickStack', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:quickStack'][] = [];
    const unsubscribe = gameBus.on('cmd:quickStack', (payload) =>
      commands.push(payload),
    );

    const noPair = render(
      <BaseOverlay
        state={makeInventoryState({
          stash: makeGrid(12, 8, [
            { instance: makeItem('s-med', 'item_medkit'), x: 0, y: 0 },
          ]),
          backpack: makeGrid(8, 6, [
            { instance: makeItem('b-scrap', 'loot_scrap'), x: 0, y: 0 },
          ]),
        })}
        seed={null}
      />,
    );
    const disabled = screen.getByRole('button', {
      name: /Quick-Stack mochila/,
    }) as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    noPair.unmount();

    render(
      <BaseOverlay
        state={makeInventoryState({
          stash: makeGrid(12, 8, [
            { instance: makeItem('s-ammo', 'ammo_9mm', 60), x: 0, y: 0 },
          ]),
          backpack: makeGrid(8, 6, [
            { instance: makeItem('b-ammo', 'ammo_9mm', 40), x: 0, y: 0 },
          ]),
        })}
        seed={null}
      />,
    );
    const button = screen.getByRole('button', {
      name: /Quick-Stack mochila/,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(commands).toEqual([undefined]);
    unsubscribe();
  });
});
