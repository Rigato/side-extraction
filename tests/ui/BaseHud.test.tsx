import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import { NEUTRAL_INPUT_UI_STATE } from '../../src/shared/gamepadMath';
import { settingsStore } from '../../src/shared/settings';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseHud } from '../../src/ui/base/BaseHud';
import {
  P3_KEYS,
  catalogWithoutP3,
  p3SyntheticCatalog,
} from '../p3Contract';
import { makeInventoryState } from './helpers';

afterEach(() => {
  settingsStore.resetPreferences();
  gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
});

describe('BaseHud — barra enxuta da Base 2D (P5.4)', () => {
  it('mostra apenas identidade, saldo, alas e TALENTOS/CONFIG/MENU PRINCIPAL', () => {
    render(<BaseHud />);

    expect(document.body.textContent).toContain('SIDE EXTRACTION');
    expect(document.body.textContent).toContain('ABRIGO');
    expect(document.body.textContent).not.toContain('ABRIGO // BASE 2D');
    expect(screen.getByRole('button', { name: /TALENTOS/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /CONFIG/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'MENU PRINCIPAL' })).toBeTruthy();

    // Nenhum atalho que pule a caminhada até os totens, nem tutorial/prompt duplicado.
    for (const text of [
      '[I]', '[B]', '[R]', '[A]', 'STASH & LOADOUT',
      'COMERCIANTE / BANCADA', 'INICIAR RAID', 'ARENA',
      'ANDE COM A/D', 'Interação disponível',
    ]) {
      expect(document.body.textContent, text).not.toContain(text);
    }
    expect(screen.queryByRole('status', { name: 'Interação disponível' })).toBeNull();
  });

  it('TALENTOS abre a árvore, CONFIG abre settings e MENU PRINCIPAL emite cmd:goToMenu', async () => {
    const user = userEvent.setup();
    const settingsEvents: boolean[] = [];
    const menuCommands: GameEventMap['cmd:goToMenu'][] = [];
    const unsubSettings = gameBus.on('ui:settings', ({ open }) =>
      settingsEvents.push(open),
    );
    const unsubMenu = gameBus.on('cmd:goToMenu', (payload) =>
      menuCommands.push(payload),
    );

    render(<BaseHud />);

    expect(gameBus.getSkillTreeOpen()).toBe(false);
    await user.click(screen.getByRole('button', { name: /TALENTOS/ }));
    expect(gameBus.getSkillTreeOpen()).toBe(true);

    await user.click(screen.getByRole('button', { name: /CONFIG/ }));
    expect(settingsEvents).toEqual([true]);
    expect(gameBus.getSettingsOpen()).toBe(true);

    await user.click(screen.getByRole('button', { name: 'MENU PRINCIPAL' }));
    expect(menuCommands).toEqual([undefined]);

    unsubSettings();
    unsubMenu();
  });

  it('exibe saldo, alas e buff pré-raid vindos do bus; sem buff nada aparece', () => {
    const { rerender } = render(<BaseHud />);
    expect(document.body.textContent).not.toContain('BUFF ');

    act(() => {
      gameBus.publishInventory(
        makeInventoryState({
          credits: 900,
          baseWings: { unlocked: [1, 2, 3] },
          preRaidBuff: { kind: 'max_hp' },
        }),
      );
    });

    expect(document.body.textContent).toContain('900 CR');
    expect(document.body.textContent).toContain('ALAS 3/3');
    expect(document.body.textContent).toContain('BUFF +15 HP');

    act(() => {
      gameBus.publishInventory(makeInventoryState({ credits: 250, preRaidBuff: null }));
    });
    rerender(<BaseHud />);
    expect(document.body.textContent).toContain('250 CR');
    expect(document.body.textContent).toContain('ALAS 1/3');
    expect(document.body.textContent).not.toContain('BUFF ');
  });

  it('prompt de interação da cena não é duplicado no HUD', () => {
    render(<BaseHud />);
    act(() => {
      gameBus.publishBaseScene({
        active: true,
        prompt: '[E] COMERCIANTE — NEGOCIAR',
      });
    });
    expect(document.body.textContent).not.toContain('[E] COMERCIANTE');
    expect(screen.queryByRole('status', { name: 'Interação disponível' })).toBeNull();
  });

  it('P3.4: glyphs de gamepad (Xbox/PlayStation) e F10/T no teclado', () => {
    gameBus.publishInputState({
      lastInputKind: 'gamepad',
      connected: true,
      id: 'Xbox Wireless Controller',
      preset: 'xbox',
      activeButtons: [],
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
    });
    const { rerender } = render(<BaseHud />);
    expect(screen.getByRole('button', { name: /\(Y\) TALENTOS/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /\(SELECT\) CONFIG/ })).toBeTruthy();

    gameBus.publishInputState({
      lastInputKind: 'gamepad',
      connected: true,
      id: 'DualSense Wireless Controller',
      preset: 'playstation',
      activeButtons: [],
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
    });
    rerender(<BaseHud />);
    expect(screen.getByRole('button', { name: /\(△\) TALENTOS/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /\(CREATE\) CONFIG/ })).toBeTruthy();

    settingsStore.setPromptMode('keyboard');
    rerender(<BaseHud />);
    expect(screen.getByRole('button', { name: /\[T\] TALENTOS/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /\[F10\] CONFIG/ })).toBeTruthy();
  });

  it('P3: HUD permanece igual com catálogo sem e com as 24 chaves publicadas', () => {
    const real = validateCatalog(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/assets/asset_catalog.json'),
          'utf8',
        ),
      ),
    );
    expect(P3_KEYS).toHaveLength(24);

    gameBus.publishCatalog({
      catalog: catalogWithoutP3(real),
      fallbackKeys: [],
      failedKeys: [],
    });
    const { rerender } = render(<BaseHud />);
    expect(screen.getByRole('button', { name: /TALENTOS/ })).toBeTruthy();

    gameBus.publishCatalog({
      catalog: p3SyntheticCatalog(real),
      fallbackKeys: [],
      failedKeys: [],
    });
    rerender(<BaseHud />);
    expect(screen.getByRole('button', { name: /TALENTOS/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /CONFIG/ })).toBeTruthy();
  });
});
