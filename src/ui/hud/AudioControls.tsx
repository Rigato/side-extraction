/**
 * Controle de áudio discreto (HUD e cabeçalho do Abrigo).
 *
 * Sem assets e sem acesso ao `AudioSystem`: lê `audio:state` retido no GameBus
 * e emite `cmd:audio:*`. O mixer do Phaser aplica e republica; a UI é só um
 * espelho. O layout segue a linguagem Noir Industrial (mono, 8/9 px, borda
 * fina) e cabe em uma linha no topo do HUD.
 */
import { useSyncExternalStore } from 'react';
import {
  formatSliderDb,
  type AudioBusId,
  type AudioChannelSettings,
} from '../../shared/audio';
import { gameBus } from '../../shared/gameBus';
import { emitUiClick } from '../audio/uiSfx';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('audio:state', onStoreChange);

const getSettings = (): AudioChannelSettings => gameBus.getAudio();

function SpeakerGlyph({ muted }: { muted: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="square"
      className={muted ? 'text-rust' : 'text-cyan'}
    >
      <path d="M2.5 6h2l3-2.5v9l-3-2.5h-2z" />
      {muted ? (
        <path d="M10 5.5 14 10.5M14 5.5 10 10.5" />
      ) : (
        <path d="M10 5.5c1.2 1.4 1.2 3.6 0 5M12 3.8c2 2.3 2 6.1 0 8.4" />
      )}
    </svg>
  );
}

interface VolumeSliderProps {
  readonly bus: AudioBusId;
  readonly label: string;
  readonly value: number;
}

function VolumeSlider({ bus, label, value }: VolumeSliderProps) {
  const dbLabel = formatSliderDb(value);

  return (
    <label
      className="flex items-center gap-1 text-[8px] tracking-[0.14em] text-muted"
      title={`${label}: ${dbLabel}`}
    >
      <span className="w-5 shrink-0">{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        aria-label={`Volume de ${label === 'SFX' ? 'efeitos' : 'ambiência'}: ${dbLabel}`}
        onChange={(event) => {
          const next = Number(event.currentTarget.value) / 100;
          gameBus.emit('cmd:audio:setBusVolume', { bus, volume: next });
        }}
        onPointerDown={() => emitUiClick(0.35)}
        className="h-1 w-12 cursor-pointer accent-cyan"
      />
    </label>
  );
}

export interface AudioControlsProps {
  className?: string;
}

export function AudioControls({ className }: AudioControlsProps) {
  const settings = useSyncExternalStore(subscribe, getSettings, getSettings);
  const muted = settings.muted;
  const presentation = usePromptPresentation();

  return (
    <div
      role="group"
      aria-label="Controle de áudio"
      className={`tac-hud pointer-events-auto flex items-center gap-2 px-2 py-1 ${
        className ?? ''
      }`}
    >
      <button
        type="button"
        aria-label="Abrir configurações"
        title={`Configurações (${presentation.label('settings')}) — áudio, gamepad, prompts e Hard Reset`}
        onClick={() => {
          emitUiClick(0.4);
          toggleSettings();
        }}
        className="flex shrink-0 items-center justify-center border border-line/80 px-1.5 py-0.5 text-cyan transition-colors hover:border-cyan/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="square"
        >
          <circle cx="8" cy="8" r="2.2" />
          <path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2M3.4 3.4l1.6 1.6M11 11l1.6 1.6M12.6 3.4 11 5M5 11l-1.6 1.6" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
        aria-pressed={muted}
        title={
          muted
            ? 'Áudio mudo — clique para reativar (volume por barramento preservado)'
            : 'Silenciar todo o áudio'
        }
        onClick={() => {
          gameBus.emit('cmd:audio:setMute', { muted: !muted });
          if (!muted) {
            emitUiClick(0.4);
          }
        }}
        className={`flex shrink-0 items-center justify-center border px-1.5 py-0.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
          muted
            ? 'border-rust/60 text-rust hover:bg-rust/10'
            : 'border-line/80 text-cyan hover:border-cyan/60'
        }`}
      >
        <SpeakerGlyph muted={muted} />
      </button>

      <VolumeSlider bus="sfx" label="SFX" value={settings.sfx} />
      <VolumeSlider bus="ambience" label="AMB" value={settings.ambience} />
    </div>
  );
}
