import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { GameState, RunState } from '../../src/shared/state';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import {
  makeGrid,
  makeInventoryState,
  makeItem,
  OverlayHarness,
} from './helpers';

describe('InventoryOverlay — TAB (T1/T3)', () => {
  it('entra no dialog, cicla com Tab e devolve o foco ao fechar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <OverlayHarness render={(close) => (
        <InventoryOverlay
          state={makeInventoryState()}
          onClose={() => {
            onClose();
            close();
          }}
        />
      )} />,
    );

    const trigger = screen.getByRole('button', { name: 'Abrir overlay' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Inventário' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Nenhum Tab sai do overlay e o gatilho permanece sem foco.
    for (let index = 0; index < 12; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.click(screen.getByRole('button', { name: /FECHAR \[TAB\]/ }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('sem onClose, FECHAR publica cmd:closeUi pelo barramento', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:closeUi'][] = [];
    gameBus.on('cmd:closeUi', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: /FECHAR \[TAB\]/ }));

    expect(commands).toEqual([undefined]);
  });

  it('na incursão esconde a coluna da stash e o RESET SAVE', () => {
    render(
      <InventoryOverlay
        state={makeInventoryState({ stashAvailable: false })}
      />,
    );

    expect(document.body.textContent).toContain('OPERADOR // INCURSÃO');
    expect(screen.queryByRole('button', { name: 'RESET SAVE' })).toBeNull();
    expect(screen.queryByText('STASH')).toBeNull();
  });

  it('seleciona a mochila equipada e pede o desequipamento pelo slot', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unequipEquipment'][] = [];
    gameBus.on('cmd:unequipEquipment', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: /^MOCHILA:/ }));

    await user.click(
      screen.getByRole('button', { name: 'DESEQUIPAR MOCHILA' }),
    );

    expect(commands).toEqual([{ slot: 'backpack' }]);
  });

  it('seleciona um colete na stash e pede o equipamento no slot armor', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:equipEquipment'][] = [];
    gameBus.on('cmd:equipEquipment', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(
      screen.getByRole('button', { name: /^Colete Balístico,/ }),
    );
    await user.click(
      screen.getByRole('button', { name: /^Equipar ARMADURA$/i }),
    );

    expect(commands).toEqual([
      { instanceId: 'ui-stash-armor', slot: 'armor' },
    ]);
  });
});

describe('InventoryOverlay — cofre do Pet (WP1.4)', () => {
  it('mostra a mini-grade, o selo SEGURO compacto, o contador e o ícone/fallback', () => {
    render(<InventoryOverlay state={makeInventoryState()} />);

    const panel = screen.getByRole('region', { name: 'Cofre pet (seguro)' });
    expect(panel.textContent).toContain('COFRE PET');
    expect(panel.textContent).toContain('SEGURO');
    // Grade e contador derivam das dimensões do cofre (2×2 = 4 células).
    expect(panel.textContent).toContain('0/4');
    expect(panel.getAttribute('title')).toContain('SOBREVIVE À MORTE');
    expect(document.body.textContent).not.toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).not.toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).not.toContain('CÉLULAS');
    // Sem catálogo publicado nos testes, o ícone cai no SVG do PetSafeIcon.
    expect(
      screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName,
    ).toBe('svg');
  });

  it('GUARDAR NO PET publica cmd:moveSafeItem para a mochila → cofre', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    await user.click(screen.getByRole('button', { name: 'GUARDAR NO PET' }));

    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-scrap' }]);
  });

  it('item 1×2 (medkit) entra no cofre 2×2 sem rotação', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);

    await user.click(screen.getByRole('button', { name: /^Medkit,/ }));
    const button = screen.getByRole('button', { name: 'GUARDAR NO PET' });

    expect((button as HTMLButtonElement).disabled).toBe(false);
    await user.click(button);

    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-medkit' }]);
  });

  it('cofre cheio desabilita GUARDAR NO PET', async () => {
    const user = userEvent.setup();
    const state = makeInventoryState({
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: {
              instanceId: 'ui-safe-ammo',
              defId: 'ammo_9mm',
              quantity: 12,
            },
            x: 0,
            y: 0,
          },
          {
            instance: {
              instanceId: 'ui-safe-meds',
              defId: 'loot_medsupplies',
              quantity: 1,
            },
            x: 1,
            y: 0,
          },
          {
            instance: {
              instanceId: 'ui-safe-keycard',
              defId: 'item_keycard',
              quantity: 1,
            },
            x: 0,
            y: 1,
          },
          {
            instance: {
              instanceId: 'ui-safe-meds-2',
              defId: 'loot_medsupplies',
              quantity: 1,
            },
            x: 1,
            y: 1,
          },
        ],
      },
    });

    render(<InventoryOverlay state={state} />);
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    const button = screen.getByRole('button', { name: 'GUARDAR NO PET' });

    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute('title')).toContain('espaço');
  });

  it('item no cofre oferece RETIRAR DO PET e publica cmd:moveSafeItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'ui-safe-keycard', defId: 'item_keycard', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    });

    render(<InventoryOverlay state={state} />);
    await user.click(screen.getByRole('button', { name: /^Cartão-chave,/ }));

    expect(document.body.textContent).toContain('COFRE PET // SEGURO');
    await user.click(screen.getByRole('button', { name: 'RETIRAR DO PET' }));

    expect(commands).toEqual([
      { direction: 'fromSafe', instanceId: 'ui-safe-keycard' },
    ]);
  });
});

describe('InventoryOverlay — Cofre Pet 100% oculto quando bloqueado (P5.4)', () => {
  const PET_TEXTS = [
    'COFRE PET', 'COFRE PET BLOQUEADO', 'COFRE DO PET BLOQUEADO',
    'PET_SAFE_LOCKED_REASON', 'PROTEGIDO NA MORTE', 'GUARDAR NO PET',
    'RETIRAR DO PET', 'COFRE SEGURO 2×2', 'Cofre seguro do companion',
  ];

  it('false ou campo ausente: nenhum texto, badge ou elemento de Cofre Pet', () => {
    for (const petUnlocked of [false, undefined]) {
      const state = makeInventoryState({
        petUnlocked,
        safeGrid: makeGrid(2, 2, [
          { instance: makeItem('locked-keycard', 'item_keycard'), x: 0, y: 0 },
        ]),
      });
      const { unmount } = render(<InventoryOverlay state={state} />);
      for (const text of PET_TEXTS) {
        expect(document.body.textContent, text).not.toContain(text);
      }
      expect(screen.queryByRole('img', { name: 'Cofre seguro do companion' })).toBeNull();
      expect(document.querySelector('[data-pet-locked]')).toBeNull();
      unmount();
    }
  });

  it('sem petUnlocked: nenhum item do cofre é selecionável e nenhum comando é emitido', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveSafeItem', (payload) =>
      commands.push(payload),
    );
    render(
      <InventoryOverlay
        state={makeInventoryState({
          petUnlocked: false,
          safeGrid: makeGrid(2, 2, [
            { instance: makeItem('locked-keycard', 'item_keycard'), x: 0, y: 0 },
          ]),
        })}
      />,
    );

    expect(screen.queryByRole('button', { name: /^Cartão-chave,/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'RETIRAR DO PET' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'GUARDAR NO PET' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    expect(commands).toEqual([]);
    unsubscribe();
  });

  it('com petUnlocked: os fluxos antigos de cofre seguem intactos', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveSafeItem', (payload) =>
      commands.push(payload),
    );
    render(<InventoryOverlay state={makeInventoryState({ petUnlocked: true })} />);

    expect(document.body.textContent).toContain('COFRE PET');
    expect(document.body.textContent).toContain('SEGURO');
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    await user.click(screen.getByRole('button', { name: 'GUARDAR NO PET' }));
    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-scrap' }]);
    unsubscribe();
  });
});

describe('InventoryOverlay — sem ações destrutivas de reset', () => {
  it('não expõe HARD RESET nem RESET SAVE em raid com stash travada', () => {
    const commands: GameEventMap['cmd:resetSave'][] = [];
    const unsubscribe = gameBus.on('cmd:resetSave', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay state={makeInventoryState({ stashAvailable: false })} />);

    expect(screen.queryByRole('button', { name: 'HARD RESET' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'RESET SAVE' })).toBeNull();
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
    expect(commands).toEqual([]);
    unsubscribe();
  });

  it('também não expõe reset no overlay com stash acessível e mantém os atalhos reais no rodapé', () => {
    render(<InventoryOverlay state={makeInventoryState({ stashAvailable: true })} />);
    expect(screen.queryByRole('button', { name: 'HARD RESET' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'RESET SAVE' })).toBeNull();
    expect(document.body.textContent).toContain(
      'ARRASTAR · CTRL+CLIQUE · DUPLO CLIQUE · SOLTAR FORA = CHÃO',
    );
    expect(document.body.textContent).not.toContain('CLIQUE NO ITEM E NA CÉLULA');
    expect(document.body.textContent).not.toContain('REV ');
  });
});


function makeRun(overrides: Partial<RunState> = {}): RunState {
  return {
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    ammo: 12,
    reserveAmmo: 45,
    backpackWeightKg: 8,
    maxBackpackWeightKg: 48,
    extractionProximity: 240,
    raidSeed: 42,
    raidClockMs: 900_000,
    extractionChannelMs: null,
    status: 'active',
    inventory: {
      weightKg: 8,
      maxWeightKg: 48,
      usedSlots: 3,
      totalSlots: 48,
      itemCount: 3,
    },
    weapon: null,
    interactPrompt: null,
    enemiesAlive: 2,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<RunState> = {}): GameState {
  return {
    tick: 1,
    fps: 60,
    player: {
      position: { x: 100, y: 100 },
      velocity: { x: 0, y: 0 },
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.2,
      grapple: 'idle',
    },
    run: makeRun(overrides),
  };
}

describe('InventoryOverlay — vitais do operador em incursão (#2)', () => {
  it('mostra VITAIS/barras em incursão (stash travada ou run ativa) e oculta fora dela', () => {
    const { rerender } = render(
      <InventoryOverlay state={makeInventoryState()} />,
    );
    expect(
      screen.queryByRole('region', { name: 'Vitais do operador' }),
    ).toBeNull();

    act(() => {
      gameBus.publishState(makeSnapshot({ status: 'idle' }));
    });
    expect(
      screen.queryByRole('region', { name: 'Vitais do operador' }),
    ).toBeNull();

    // Run ativa já conta como incursão mesmo com a stash acessível.
    act(() => {
      gameBus.publishState(
        makeSnapshot({
          status: 'active',
          hp: 64,
          maxHp: 100,
          stamina: 42,
          maxStamina: 100,
        }),
      );
    });
    const vitals = screen.getByRole('region', { name: 'Vitais do operador' });
    expect(vitals.textContent).not.toContain('VITAIS DO OPERADOR');
    expect(vitals.textContent).not.toContain('%');
    expect(vitals.textContent).toContain('HP 64/100');
    expect(vitals.textContent).toContain('ESTAMINA 42/100');
    const hpBar = screen.getByRole('meter', { name: 'Vida do operador (HP)' });
    const staminaBar = screen.getByRole('meter', {
      name: 'Estamina do operador',
    });
    expect(hpBar.getAttribute('aria-valuenow')).toBe('64');
    expect(hpBar.getAttribute('aria-valuemax')).toBe('100');
    expect(staminaBar.getAttribute('aria-valuenow')).toBe('42');
    expect(staminaBar.getAttribute('aria-valuemax')).toBe('100');

    // Stash travada por si só também é incursão, mesmo com run idle.
    act(() => {
      gameBus.publishState(
        makeSnapshot({
          status: 'idle',
          hp: 20,
          maxHp: 100,
          stamina: 0,
          maxStamina: 100,
        }),
      );
    });
    rerender(
      <InventoryOverlay state={makeInventoryState({ stashAvailable: false })} />,
    );
    expect(screen.getByRole('region', { name: 'Vitais do operador' }).textContent).toContain(
      'HP 20/100',
    );

    // Abrigo (stash acessível, run não ativa): bloco não é renderizado.
    rerender(
      <InventoryOverlay state={makeInventoryState({ stashAvailable: true })} />,
    );
    expect(
      screen.queryByRole('region', { name: 'Vitais do operador' }),
    ).toBeNull();
  });

  it('é reativo a state:snapshot em tempo real (ex.: usar Medkit atualiza HP/barras)', async () => {
    const user = userEvent.setup();
    const uses: GameEventMap['cmd:useItem'][] = [];
    gameBus.on('cmd:useItem', (payload) => {
      uses.push(payload);
    });

    act(() => {
      gameBus.publishState(
        makeSnapshot({
          status: 'active',
          hp: 40,
          maxHp: 100,
          stamina: 30,
          maxStamina: 100,
        }),
      );
    });
    render(
      <InventoryOverlay state={makeInventoryState({ stashAvailable: false })} />,
    );
    expect(screen.getByText('HP 40/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 30/100')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /^Medkit,/ }));
    await user.click(screen.getByRole('button', { name: 'USAR' }));
    expect(uses).toEqual([{ instanceId: 'ui-medkit' }]);

    // O loop publica o snapshot pós-cura; o overlay reflete na hora.
    act(() => {
      gameBus.publishState(
        makeSnapshot({
          status: 'active',
          hp: 75,
          maxHp: 100,
          stamina: 30,
          maxStamina: 100,
        }),
      );
    });
    expect(screen.getByText('HP 75/100')).toBeTruthy();
    expect(screen.queryByText('HP 40/100')).toBeNull();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuenow'),
    ).toBe('75');

    // Novo dano: HP menor atualiza texto e barra sem remontar o overlay.
    act(() => {
      gameBus.publishState(
        makeSnapshot({
          status: 'active',
          hp: 18,
          maxHp: 100,
          stamina: 12,
          maxStamina: 100,
        }),
      );
    });
    expect(screen.getByText('HP 18/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 12/100')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuenow'),
    ).toBe('18');
    expect(
      screen
        .getByRole('meter', { name: 'Estamina do operador' })
        .getAttribute('aria-valuenow'),
    ).toBe('12');
  });
});
