import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import {
  arenaReward,
  createInactiveArenaState,
  type ArenaEndedPayload,
  type ArenaHudState,
} from '../../src/shared/arenaMath';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { ArenaHud } from '../../src/ui/arena/ArenaHud';
import { ArenaOverlay } from '../../src/ui/arena/ArenaOverlay';
import {
  catalogWithoutP3,
  p3SyntheticCatalog,
} from '../p3Contract';

function arenaState(overrides: Partial<ArenaHudState> = {}): ArenaHudState {
  return {
    ...createInactiveArenaState(),
    active: true,
    seed: 42,
    wave: 2,
    wavesCleared: 2,
    phase: 'combat',
    hp: 80,
    maxHp: 100,
    enemiesAlive: 4,
    kills: 5,
    elapsedMs: 61_000,
    reward: arenaReward(2),
    ...overrides,
  };
}

function endedPayload(
  overrides: Partial<ArenaEndedPayload> = {},
): ArenaEndedPayload {
  return {
    outcome: 'extracted',
    seed: 42,
    wavesCleared: 3,
    kills: 6,
    elapsedMs: 75_000,
    reward: arenaReward(3),
    granted: {
      credits: arenaReward(3).credits,
      items: arenaReward(3).items,
      convertedItems: [],
      convertedCredits: 0,
    },
    xp: 250,
    xpSummary: {
      xp: 250,
      levelBefore: 1,
      levelAfter: 2,
      pointsGained: 1,
      leveledUp: true,
      source: 'arena',
    },
    ...overrides,
  };
}

describe('ArenaOverlay — modal de perk (1 de 3)', () => {
  it('mostra 3 perks e emite cmd:chooseArenaPerk com o id escolhido', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:chooseArenaPerk'][] = [];
    const unsubscribe = gameBus.on('cmd:chooseArenaPerk', (payload) =>
      commands.push(payload),
    );

    render(
      <ArenaOverlay
        state={arenaState({
          phase: 'perk',
          wave: 1,
          wavesCleared: 1,
          enemiesAlive: 0,
          reward: arenaReward(1),
          perkChoices: ['fire_rate', 'max_hp', 'incendiary'],
        })}
      />,
    );

    expect(
      screen.getByRole('dialog', { name: 'Escolha de perk da Arena' }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain('CADÊNCIA +20%');
    expect(document.body.textContent).toContain('+25 HP MÁXIMO');
    expect(document.body.textContent).toContain('MUNIÇÃO INCENDIÁRIA');

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);

    await user.click(
      screen.getByRole('button', { name: /MUNIÇÃO INCENDIÁRIA/ }),
    );
    expect(commands).toEqual([{ perkId: 'incendiary' }]);
    unsubscribe();
  });
});

describe('ArenaOverlay — P3 (catálogo ausente/publicado)', () => {
  it('modal de perk renderiza sem depender das chaves P3 do catálogo', () => {
    const real = validateCatalog(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/assets/asset_catalog.json'),
          'utf8',
        ),
      ),
    );
    const state = arenaState({
      phase: 'perk',
      wave: 1,
      wavesCleared: 1,
      enemiesAlive: 0,
      reward: arenaReward(1),
      perkChoices: ['fire_rate', 'max_hp', 'incendiary'],
    });

    gameBus.publishCatalog({
      catalog: catalogWithoutP3(real),
      fallbackKeys: [],
      failedKeys: [],
    });
    const absent = render(<ArenaOverlay state={state} />);
    expect(
      screen.getByRole('dialog', { name: 'Escolha de perk da Arena' }),
    ).toBeTruthy();
    absent.unmount();

    gameBus.publishCatalog({
      catalog: p3SyntheticCatalog(real),
      fallbackKeys: [],
      failedKeys: [],
    });
    render(<ArenaOverlay state={state} />);
    expect(
      screen.getByRole('dialog', { name: 'Escolha de perk da Arena' }),
    ).toBeTruthy();
  });
});

describe('ArenaOverlay — escolha extrair vs próxima onda', () => {
  it('exibe prêmios acumulados e emite cmd:extractArena / cmd:nextArenaWave', async () => {
    const user = userEvent.setup();
    const extracts: GameEventMap['cmd:extractArena'][] = [];
    const nexts: Array<GameEventMap['cmd:nextArenaWave']> = [];
    const unsubExtract = gameBus.on('cmd:extractArena', (payload) =>
      extracts.push(payload),
    );
    const unsubNext = gameBus.on('cmd:nextArenaWave', (payload) =>
      nexts.push(payload),
    );

    const state = arenaState({
      phase: 'choice',
      wave: 2,
      wavesCleared: 2,
      kills: 7,
      elapsedMs: 91_000,
      perkCounts: { fire_rate: 1 },
      reward: arenaReward(2),
    });
    render(<ArenaOverlay state={state} />);

    expect(
      screen.getByRole('dialog', { name: 'Extrair ou próxima onda' }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain('90 CR');
    expect(document.body.textContent).toContain('Sucata ×2');
    expect(document.body.textContent).toContain('Suprimentos médicos ×1');

    await user.click(
      screen.getByRole('button', { name: 'EXTRAIR AGORA COM RECOMPENSAS' }),
    );
    expect(extracts).toEqual([
      { seed: 42, wavesCleared: 2, kills: 7, elapsedMs: 91_000 },
    ]);

    await user.click(screen.getByRole('button', { name: 'PRÓXIMA ONDA' }));
    expect(nexts).toEqual([undefined]);
    unsubExtract();
    unsubNext();
  });
});

describe('ArenaOverlay — resultado final', () => {
  it('extração mostra resumo, XP e VOLTAR À BASE emite cmd:goToBase', async () => {
    const user = userEvent.setup();
    const baseCommands: Array<GameEventMap['cmd:goToBase']> = [];
    const unsubscribe = gameBus.on('cmd:goToBase', (payload) =>
      baseCommands.push(payload),
    );

    render(
      <ArenaOverlay
        state={arenaState({
          phase: 'ended',
          outcome: 'extracted',
          wavesCleared: 3,
          reward: arenaReward(3),
        })}
        ended={endedPayload()}
      />,
    );

    expect(
      screen.getByRole('dialog', { name: 'Resultado da Arena' }),
    ).toBeTruthy();
    expect(document.body.textContent).toContain('ARENA EXTRAÍDA');
    expect(document.body.textContent).toContain('+250');
    expect(document.body.textContent).toContain('PRÊMIOS // CREDITADOS');

    await user.click(screen.getByRole('button', { name: 'VOLTAR À BASE' }));
    expect(baseCommands).toEqual([undefined]);
    unsubscribe();
  });

  it('morte informa prêmios perdidos e preservação de equipamento/stash', () => {
    render(
      <ArenaOverlay
        state={arenaState({
          phase: 'ended',
          outcome: 'dead',
          wavesCleared: 2,
          reward: arenaReward(2),
        })}
        ended={endedPayload({
          outcome: 'dead',
          wavesCleared: 2,
          granted: null,
          xp: 25,
          xpSummary: {
            xp: 25,
            levelBefore: 1,
            levelAfter: 1,
            pointsGained: 0,
            leveledUp: false,
            source: 'arena',
          },
        })}
      />,
    );

    expect(document.body.textContent).toContain('OPERADOR CAIU NA ARENA');
    expect(document.body.textContent).toContain(
      'EQUIPAMENTO E STASH PRESERVADOS',
    );
    expect(document.body.textContent).toContain(
      'PRÊMIOS // NÃO EXTRAÍDOS (PERDIDOS)',
    );
    expect(document.body.textContent).toContain('+25');
  });
});

describe('ArenaHud — onda, HP, inimigos e prêmios', () => {
  it('mostra status e desabilita extração fora da fase choice', () => {
    render(<ArenaHud state={arenaState({ phase: 'combat' })} />);

    expect(document.body.textContent).toContain('ONDA 02');
    expect(document.body.textContent).toContain('INIMIGOS 04');
    expect(document.body.textContent).toContain('HP 80/100');
    expect(document.body.textContent).toContain('90 CR');
    const extract = screen.getByRole('button', {
      name: /EXTRAIR AGORA/,
    }) as HTMLButtonElement;
    expect(extract.disabled).toBe(true);
    expect(
      screen.getByRole('progressbar', { name: 'HP do operador na Arena' }),
    ).toBeTruthy();
  });

  it('quando phase=choice habilita extrair e emite cmd:extractArena com o estado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:extractArena'][] = [];
    const unsubscribe = gameBus.on('cmd:extractArena', (payload) =>
      commands.push(payload),
    );
    const state = arenaState({
      phase: 'choice',
      wavesCleared: 2,
      kills: 7,
      elapsedMs: 91_000,
    });
    render(<ArenaHud state={state} />);

    const extract = screen.getByRole('button', {
      name: /EXTRAIR AGORA/,
    }) as HTMLButtonElement;
    expect(extract.disabled).toBe(false);

    // Também valida a retenção do GameBus via hook (estado sem override).
    act(() => {
      gameBus.publishArenaState(state);
    });
    await user.click(extract);
    expect(commands).toEqual([
      { seed: 42, wavesCleared: 2, kills: 7, elapsedMs: 91_000 },
    ]);
    unsubscribe();
  });

  it('estado inativo não renderiza HUD', () => {
    const { container } = render(
      <ArenaHud state={createInactiveArenaState()} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
