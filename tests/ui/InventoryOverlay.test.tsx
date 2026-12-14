import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { makeInventoryState, OverlayHarness } from './helpers';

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
  it('mostra a mini-grade, o badge PROTEGIDO NA MORTE, o contador e o ícone/fallback', () => {
    render(<InventoryOverlay state={makeInventoryState()} />);

    expect(document.body.textContent).toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).toContain('0/4 CÉLULAS');
    // Grade e contador derivam das dimensões do cofre (2×2 = 4 células).
    expect(document.body.textContent).toContain('2×2 · 0/4 CÉLULAS');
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

describe('InventoryOverlay — HARD RESET temporário (2 cliques)', () => {
  it('fica visível em raid com stash travada e só emite cmd:resetSave no 2º clique', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:resetSave'][] = [];
    const unsubscribe = gameBus.on('cmd:resetSave', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay state={makeInventoryState({ stashAvailable: false })} />);

    const button = screen.getByRole('button', { name: 'HARD RESET' });
    expect(screen.queryByRole('button', { name: 'RESET SAVE' })).toBeNull();

    await user.click(button);
    expect(commands).toEqual([]);
    const confirm = screen.getByRole('button', {
      name: /Confirmar HARD RESET/i,
    });
    await user.click(confirm);

    expect(commands).toEqual([undefined]);
    expect(screen.getByRole('button', { name: 'HARD RESET' })).toBeTruthy();
    unsubscribe();
  });

  it('fica visível no overlay com stash acessível', () => {
    render(<InventoryOverlay state={makeInventoryState({ stashAvailable: true })} />);
    expect(screen.getByRole('button', { name: 'HARD RESET' })).toBeTruthy();
  });
});
