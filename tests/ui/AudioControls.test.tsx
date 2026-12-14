import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_AUDIO_SETTINGS,
  formatSliderDb,
} from '../../src/shared/audio';
import { gameBus } from '../../src/shared/gameBus';
import { AudioControls } from '../../src/ui/hud/AudioControls';

afterEach(() => {
  gameBus.publishAudio(DEFAULT_AUDIO_SETTINGS);
});

describe('AudioControls — espelho do mixer via Event Bus', () => {
  it('mostra mute/sliders e emite cmd:audio:* sem tocar no AudioSystem', async () => {
    const user = userEvent.setup();
    const muteEvents: boolean[] = [];
    const volumeEvents: { bus: string; volume: number }[] = [];
    gameBus.on('cmd:audio:setMute', ({ muted }) => muteEvents.push(muted));
    gameBus.on('cmd:audio:setBusVolume', ({ bus, volume }) =>
      volumeEvents.push({ bus, volume }),
    );

    gameBus.publishAudio({ muted: false, sfx: 0.8, ambience: 0.7 });
    render(<AudioControls />);

    await user.click(screen.getByRole('button', { name: 'Silenciar áudio' }));
    expect(muteEvents).toEqual([true]);

    const [sfx] = screen.getAllByRole('slider');
    expect(sfx).toBeDefined();
    if (!sfx) {
      return;
    }
    fireEvent.change(sfx, { target: { value: '50' } });

    expect(volumeEvents.at(-1)).toEqual({ bus: 'sfx', volume: 0.5 });
  });

  it('reflete o audio:state retido (mute vindo do mixer)', () => {
    gameBus.publishAudio({ muted: true, sfx: 0.4, ambience: 0.2 });
    render(<AudioControls />);

    const mute = screen.getByRole('button', { name: 'Ativar áudio' });
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTitle(`SFX: ${formatSliderDb(0.4)}`)).toBeTruthy();
  });
});
