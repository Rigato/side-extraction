import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import type { AssetCatalog, CatalogReport } from '../../src/shared/assets';
import {
  DEFAULT_AUDIO_SETTINGS,
  type AudioBusId,
  type AudioChannelSettings,
} from '../../src/shared/audio';
import {
  NEUTRAL_INPUT_UI_STATE,
  type InputUiState,
} from '../../src/shared/gamepadMath';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import {
  SETTINGS_STORAGE_KEY,
  parseSettings,
  settingsStore,
} from '../../src/shared/settings';
import {
  closeSettings,
  toggleSettings,
  useSettingsOpen,
} from '../../src/ui/hooks/useSettings';
import {
  BRIGHTNESS_ICON_KEY,
  SettingsOverlay,
} from '../../src/ui/settings/SettingsOverlay';

const realCatalog = validateCatalog(
  JSON.parse(
    readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
  ),
);

function publishBrightness(available = true): void {
  const entry = realCatalog.assets[BRIGHTNESS_ICON_KEY];
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${BRIGHTNESS_ICON_KEY}`);
  }
  const assets: AssetCatalog['assets'] = {
    [BRIGHTNESS_ICON_KEY]: { ...entry, available },
  };
  const catalog: AssetCatalog = {
    version: realCatalog.version,
    grid: realCatalog.grid,
    assets,
  };
  const report: CatalogReport = { catalog, fallbackKeys: [], failedKeys: [] };
  gameBus.publishCatalog(report);
}

function SettingsHost() {
  const open = useSettingsOpen();
  return (
    <>
      <button type="button" onClick={() => toggleSettings()}>
        Abrir configurações
      </button>
      {open ? <SettingsOverlay onClose={closeSettings} /> : null}
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  settingsStore.resetPreferences();
  settingsStore.applyAudioState(DEFAULT_AUDIO_SETTINGS);
  gameBus.publishAudio(DEFAULT_AUDIO_SETTINGS);
  gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
  gameBus.publishSettingsOpen(false);
});

describe('SettingsOverlay — abertura, foco e fechamento', () => {
  it('abre/fecha pelo bus, prende o foco no dialog e fecha com Esc', async () => {
    const user = userEvent.setup();
    render(<SettingsHost />);

    const trigger = screen.getByRole('button', {
      name: 'Abrir configurações',
    });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Configurações' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    for (let index = 0; index < 6; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(gameBus.getSettingsOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Configurações' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'FECHAR [ESC]' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('mostra as seções de áudio, gamepad, prompts, mapeamento e Hard Reset', () => {
    render(<SettingsOverlay />);
    expect(screen.getByRole('dialog', { name: 'Configurações' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Áudio' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Gamepad' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Iluminação' })).toBeTruthy();
    expect(
      screen.getByRole('region', { name: 'Indicador de gamepad' }),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Hard Reset' })).toBeTruthy();
    expect(
      screen.getByRole('group', { name: 'Modo de prompts' }),
    ).toBeTruthy();
  });
});

describe('SettingsOverlay — áudio em tempo real', () => {
  it('sliders e mute emitem os comandos cmd:audio:* e refletem audio:state', async () => {
    const user = userEvent.setup();
    const muteEvents: boolean[] = [];
    const volumeEvents: Array<{ bus: AudioBusId; volume: number }> = [];
    const unsubMute = gameBus.on('cmd:audio:setMute', ({ muted }) =>
      muteEvents.push(muted),
    );
    const unsubVolume = gameBus.on('cmd:audio:setBusVolume', ({ bus, volume }) =>
      volumeEvents.push({ bus, volume }),
    );

    gameBus.publishAudio({ muted: false, sfx: 0.8, ambience: 0.7 });
    render(<SettingsOverlay />);

    await user.click(screen.getByRole('button', { name: 'Silenciar áudio' }));
    expect(muteEvents).toEqual([true]);

    const sfx = screen.getByLabelText(
      'Volume de efeitos (SFX)',
    ) as HTMLInputElement;
    const ambience = screen.getByLabelText(
      'Volume de ambiência',
    ) as HTMLInputElement;
    expect(sfx.value).toBe('80');
    expect(ambience.value).toBe('70');

    fireEvent.change(sfx, { target: { value: '50' } });
    fireEvent.change(ambience, { target: { value: '25' } });
    expect(volumeEvents).toEqual([
      { bus: 'sfx', volume: 0.5 },
      { bus: 'ambience', volume: 0.25 },
    ]);

    // Sem mixer real no teste, o espelho do bus atualiza a UI quando o
    // AudioSystem (ou o teste) publica audio:state.
    act(() => {
      const next: AudioChannelSettings = {
        muted: true,
        sfx: 0.4,
        ambience: 0.2,
      };
      gameBus.publishAudio(next);
    });
    const muteButton = screen.getByRole('button', { name: 'Ativar áudio' });
    expect(muteButton.getAttribute('aria-pressed')).toBe('true');
    expect(
      (screen.getByLabelText('Volume de efeitos (SFX)') as HTMLInputElement)
        .value,
    ).toBe('40');
    expect(
      (screen.getByLabelText('Volume de ambiência') as HTMLInputElement).value,
    ).toBe('20');

    unsubMute();
    unsubVolume();
  });
});

describe('SettingsOverlay — preferências de gamepad persistem em tempo real', () => {
  it('deadzone, sensibilidade e modo de prompts atualizam o store e localStorage', async () => {
    const user = userEvent.setup();
    render(<SettingsOverlay />);

    const deadzone = screen.getByLabelText(
      'Deadzone do gamepad',
    ) as HTMLInputElement;
    const sensitivity = screen.getByLabelText(
      'Sensibilidade da mira',
    ) as HTMLInputElement;
    expect(deadzone.value).toBe('18');
    expect(sensitivity.value).toBe('100');

    fireEvent.change(deadzone, { target: { value: '25' } });
    fireEvent.change(sensitivity, { target: { value: '150' } });
    await user.click(screen.getByRole('radio', { name: 'Gamepad' }));

    expect(settingsStore.getPreferences()).toEqual({
      deadzone: 0.25,
      aimSensitivity: 1.5,
      promptMode: 'gamepad',
      ambientVisibility: 40,
    });
    const stored = parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
    expect(stored).toEqual({
      deadzone: 0.25,
      aimSensitivity: 1.5,
      promptMode: 'gamepad',
      ambientVisibility: 40,
    });
    expect(
      (screen.getByRole('radio', { name: 'Gamepad' }) as HTMLElement).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(document.body.textContent).toContain('0.25');
    expect(document.body.textContent).toContain('1.50×');
  });

  it('indicador mostra conexão, layout, botões ativos e glyphs por preset', () => {
    const { rerender } = render(<SettingsOverlay />);
    expect(document.body.textContent).toContain('DESCONECTADO');
    expect(document.body.textContent).toContain('SEM CONTROLE');

    const xbox: InputUiState = {
      lastInputKind: 'gamepad',
      connected: true,
      id: 'Xbox Wireless Controller',
      preset: 'xbox',
      activeButtons: ['jump', 'fire'],
      moveX: 0.5,
      moveY: -0.25,
      aimX: 1,
      aimY: 0,
    };
    act(() => {
      gameBus.publishInputState(xbox);
    });
    rerender(<SettingsOverlay />);

    expect(document.body.textContent).toContain('CONECTADO');
    expect(document.body.textContent).toContain('LAYOUT XBOX');
    expect(document.body.textContent).toContain('Xbox Wireless Controller');
    expect(
      document.querySelector('[data-active-button="jump"]')?.textContent,
    ).toBe('jump');
    expect(
      document.querySelector('[data-active-button="fire"]')?.textContent,
    ).toBe('fire');
    expect(document.body.textContent).toContain('(RT)');
    expect(document.body.textContent).toContain('(LT/RB)');

    const ps: InputUiState = {
      ...xbox,
      id: 'DualSense Wireless Controller',
      preset: 'playstation',
      activeButtons: ['interact'],
    };
    act(() => {
      gameBus.publishInputState(ps);
    });
    rerender(<SettingsOverlay />);
    expect(document.body.textContent).toContain('LAYOUT PLAYSTATION');
    expect(document.body.textContent).toContain('(○)');
    expect(document.body.textContent).toContain('(L2/R1)');

    act(() => {
      gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
    });
    rerender(<SettingsOverlay />);
    expect(document.body.textContent).toContain('DESCONECTADO');
  });
});

describe('SettingsOverlay — Hard Reset em 2 cliques', () => {
  it('arma no primeiro clique e só emite cmd:resetSave no segundo', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:resetSave'][] = [];
    const unsubscribe = gameBus.on('cmd:resetSave', (payload) =>
      commands.push(payload),
    );

    render(<SettingsOverlay />);
    const first = screen.getByRole('button', { name: 'HARD RESET' });
    expect(first.getAttribute('aria-pressed')).toBe('false');

    await user.click(first);
    expect(commands).toEqual([]);
    const armed = screen.getByRole('button', {
      name: 'Confirmar HARD RESET do perfil',
    });
    expect(armed.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toContain('CONFIRMAR HARD RESET?');

    await user.click(armed);
    expect(commands).toEqual([undefined]);
    expect(
      screen.getByRole('button', { name: 'HARD RESET' }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('false');
    unsubscribe();
  });

  it('chama onClose ao clicar no único botão FECHAR [ESC]', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SettingsOverlay onClose={onClose} />);
    expect(
      screen.queryByRole('button', { name: 'APLICAR E FECHAR' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'FECHAR [ESC]' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SettingsOverlay — WP4.2 brilho/penumbra ambiente', () => {
  it('slider 0..100 mostra o valor atual, hint e persiste em tempo real', () => {
    render(<SettingsOverlay />);

    const slider = screen.getByLabelText(
      'Brilho/penumbra ambiente',
    ) as HTMLInputElement;
    expect(slider.type).toBe('range');
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('100');
    expect(slider.step).toBe('1');
    expect(slider.value).toBe('40');
    expect(document.body.textContent).toContain('40%');
    expect(document.body.textContent).toContain('0% = escuridão profunda');
    expect(document.body.textContent).toContain('40% = penumbra equilibrada');
    expect(document.body.textContent).toContain('100% = mais legível');
    expect(document.body.textContent).not.toContain(SETTINGS_STORAGE_KEY);
    expect(document.body.textContent).not.toContain('Persiste em');

    fireEvent.change(slider, { target: { value: '0' } });
    expect(settingsStore.getSnapshot().ambientVisibility).toBe(0);
    expect(screen.getByLabelText('Brilho/penumbra ambiente')).toHaveProperty(
      'value',
      '0',
    );
    expect(document.body.textContent).toContain('0%');

    fireEvent.change(screen.getByLabelText('Brilho/penumbra ambiente'), {
      target: { value: '100' },
    });
    expect(settingsStore.getSnapshot().ambientVisibility).toBe(100);
    const stored = parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
    expect(stored.ambientVisibility).toBe(100);
    expect(document.body.textContent).toContain('100%');
  });

  it('usa icon_brightness do catálogo e cai no SVG quando o PNG não está publicado', () => {
    publishBrightness(true);
    const { rerender } = render(<SettingsOverlay />);
    const image = screen.getByRole('img', { name: 'Brilho ambiente' });
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('src')).toContain(
      'assets/ui/icons/icon_brightness.png',
    );

    publishBrightness(false);
    rerender(<SettingsOverlay />);
    const glyph = screen.getByRole('img', { name: 'Brilho ambiente' });
    expect(glyph.tagName).toBe('svg');
    expect(glyph.getAttribute('viewBox')).toBe('0 0 32 32');
  });

  it('funciona em qualquer tela: sem estado de save/raid publicado no bus', () => {
    // O setup limpa o GameBus antes de cada teste; o overlay lê somente as
    // stores globais (settings/áudio/input), nunca uma cena Phaser.
    render(<SettingsOverlay />);
    expect(screen.getByRole('dialog', { name: 'Configurações' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Iluminação' })).toBeTruthy();
    expect(gameBus.getInputState().connected).toBe(false);
    fireEvent.change(screen.getByLabelText('Brilho/penumbra ambiente'), {
      target: { value: '65' },
    });
    expect(settingsStore.getPreferences().ambientVisibility).toBe(65);
  });
});
