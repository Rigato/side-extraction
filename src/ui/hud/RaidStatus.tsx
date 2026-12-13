import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import { RAID_CONFIG } from '../../shared/raid';
import type { RunState, TacticalHudState } from '../../shared/state';
import { SegmentedBar } from '../components/SegmentedBar';
import { useGameState } from '../hooks/useGameState';
import {
  clockTone,
  formatElapsedMs,
  formatProximityMeters,
  formatSeed,
  type ClockTone,
} from '../raid/resultViewMath';

interface ClockToneStyle {
  readonly value: string;
  readonly border: string;
  readonly bar: 'cyan' | 'amber' | 'rust';
  readonly pulse: boolean;
}

const CLOCK_TONE_STYLE: Record<ClockTone, ClockToneStyle> = {
  normal: {
    value: 'text-ink',
    border: 'border-line/90',
    bar: 'cyan',
    pulse: false,
  },
  warn: {
    value: 'text-amber',
    border: 'border-amber/60',
    bar: 'amber',
    pulse: false,
  },
  critical: {
    value: 'text-rust',
    border: 'border-rust/70',
    bar: 'rust',
    pulse: true,
  },
};

const subscribeTactical = (onStoreChange: () => void) =>
  gameBus.on('hud:tactical', onStoreChange);
const getTacticalSnapshot = (): TacticalHudState | null => gameBus.getTacticalHud();

/** Estado tático retido no barramento (o React pode montar depois do Phaser). */
function useTacticalHud(): TacticalHudState | null {
  return useSyncExternalStore(
    subscribeTactical,
    getTacticalSnapshot,
    getTacticalSnapshot,
  );
}

export interface RaidStatusProps {
  /**
   * Override para preview/testes. Sem ele lê `run` do snapshot de 10 Hz.
   * `null` (ou `raidSeed` ausente) esconde o painel, como na sala de teste.
   */
  run?: RunState | null;
  className?: string;
}

function AntennaGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      className={className}
    >
      <path d="M8 14V7M4.5 3.5a5 5 0 0 1 7 0M2 1.5a8.5 8.5 0 0 1 12 0" />
      <circle cx="8" cy="7" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Pill de relógio e extração da raid, no topo central.
 *
 * Deliberadamente compacto: relógio grande e tabular, barra segmentada fina,
 * distância de extração e badges só quando relevantes (keycard/cofre/seed).
 * Retorna `null` fora de uma raid real (`raidSeed` ausente/null), como antes.
 */
export function RaidStatus({ run: runOverride, className }: RaidStatusProps) {
  const snapshot = useGameState();
  const tactical = useTacticalHud();
  const run =
    runOverride === undefined ? (snapshot?.run ?? null) : runOverride;
  const seed = run?.raidSeed ?? null;

  if (!run || seed === null) {
    return null;
  }

  const remaining = run.raidClockMs ?? null;
  const tone = remaining === null ? 'normal' : clockTone(remaining);
  const style = CLOCK_TONE_STYLE[tone];
  const clockLabel = remaining === null ? '—' : formatElapsedMs(remaining);

  const proximity = run.extractionProximity;
  const channelMs = run.extractionChannelMs ?? null;
  const channelSeconds = channelMs === null ? null : (channelMs / 1000).toFixed(1);

  return (
    <aside
      aria-label="Telemetria da raid"
      className={`tac-hud tac-topline pointer-events-auto absolute left-1/2 top-4 w-[17.5rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 border ${style.border} px-3 py-2 sm:w-[19.5rem] ${className ?? ''}`}
    >
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-0.5 ${
          tone === 'critical'
            ? 'bg-rust/80 animate-rust-pulse'
            : tone === 'warn'
              ? 'bg-amber/80'
              : 'bg-cyan/60'
        }`}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[9px] tracking-[0.24em] text-muted">RAID // RELÓGIO</p>
          <p
            role="timer"
            aria-label={`Tempo restante da raid: ${clockLabel}`}
            className={`tac-digits mt-0.5 text-2xl font-bold leading-none ${style.value} ${
              style.pulse ? 'animate-rust-pulse' : ''
            }`}
          >
            {clockLabel}
          </p>
        </div>

        <div className="flex min-w-0 flex-col items-end gap-1">
          {channelMs !== null ? (
            <span className="border border-amber/70 bg-amber/10 px-1.5 py-0.5 text-[8px] tracking-[0.16em] text-amber animate-rust-pulse">
              EXTRAINDO {channelSeconds}s
            </span>
          ) : proximity !== null ? (
            <span
              className="flex items-center gap-1 border border-cyan/50 px-1.5 py-0.5 text-[9px] tracking-[0.14em] text-cyan"
              title={`Distância até o ponto de extração (${Math.round(proximity)} px)`}
            >
              <AntennaGlyph />
              EXTR {formatProximityMeters(proximity)}
            </span>
          ) : (
            <span className="border border-line/80 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-muted/80">
              EXTR —
            </span>
          )}

          <div className="flex flex-wrap items-center justify-end gap-1">
            {tactical?.hasKeycard && (
              <span
                className="border border-cyan/45 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-cyan"
                title="Cartão de acesso ao cofre no inventário"
              >
                KEYCARD
              </span>
            )}
            {tactical?.vaultDoorOpen && (
              <span
                className="border border-olive/45 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-olive"
                title="A porta do cofre foi aberta nesta incursão"
              >
                COFRE ABERTO
              </span>
            )}
            <span
              className="border border-line/80 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-muted"
              title={`Semente ${formatSeed(seed)}`}
            >
              SEED {formatSeed(seed)}
            </span>
          </div>
        </div>
      </div>

      <SegmentedBar
        className="mt-1.5"
        bare
        size="sm"
        segments={18}
        tone={style.bar}
        value={remaining ?? 0}
        max={RAID_CONFIG.clockDefaultMs}
        ariaLabel="Tempo restante da raid"
        pulse={style.pulse}
      />

      {channelMs !== null && (
        <div className="mt-1">
          <SegmentedBar
            bare
            size="sm"
            segments={12}
            tone="amber"
            value={Math.min(channelMs, RAID_CONFIG.extractionChannelMs)}
            max={RAID_CONFIG.extractionChannelMs}
            ariaLabel="Progresso do canal de extração"
          />
        </div>
      )}
    </aside>
  );
}
