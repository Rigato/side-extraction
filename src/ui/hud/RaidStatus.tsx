import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import { RAID_CONFIG } from '../../shared/raid';
import type { RunState, TacticalHudState } from '../../shared/state';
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
  readonly badge: string;
  readonly bar: string;
  readonly label: string;
}

const CLOCK_TONE_STYLE: Record<ClockTone, ClockToneStyle> = {
  normal: {
    value: 'text-ink',
    badge: 'border-line text-muted',
    bar: 'bg-cyan',
    label: 'NOMINAL',
  },
  warn: {
    value: 'text-amber',
    badge: 'border-amber/50 text-amber',
    bar: 'bg-amber',
    label: 'ATENÇÃO 3:00',
  },
  critical: {
    value: 'text-rust',
    badge: 'border-rust/60 text-rust',
    bar: 'bg-rust',
    label: 'ALERTA 0:30',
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

function Row({
  label,
  value,
  tone = 'text-ink',
  title,
}: {
  label: string;
  value: string;
  tone?: string;
  title?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={`text-right ${tone}`} title={title ?? value}>
        {value}
      </dd>
    </div>
  );
}

/**
 * Telemetria da raid: relógio, proximidade/canal de extração e seed.
 *
 * Componente solto — a integração no `DebugHud` é do WP7. Retorna `null`
 * quando `raidSeed` é ausente/null (sala de teste e modos fora da raid), então
 * o painel de teste não aparece sem uma raid real. As constantes e a faixa do
 * relógio vivem em `resultViewMath` (domínio de raid); `baseViewMath` cuida só
 * do abrigo.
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
  const clockLabel =
    remaining === null ? '—' : formatElapsedMs(remaining);
  const clockPercent =
    remaining === null
      ? 0
      : Math.min(
          100,
          Math.max(0, (remaining / RAID_CONFIG.clockDefaultMs) * 100),
        );

  const proximity = run.extractionProximity;
  const channelMs = run.extractionChannelMs ?? null;
  const channelPercent =
    channelMs === null
      ? 0
      : Math.min(
          100,
          Math.max(0, (channelMs / RAID_CONFIG.extractionChannelMs) * 100),
        );

  return (
    <aside
      aria-label="Telemetria da raid"
      className={`w-full border border-line bg-panel/95 ${className ?? ''}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-[10px] tracking-[0.22em] text-muted">
            RAID // TELEMETRIA
          </p>
          <span
            className={`shrink-0 border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${style.badge}`}
          >
            {style.label}
          </span>
        </div>
        <span
          className="shrink-0 border border-cyan/35 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-cyan"
          title={`Semente ${formatSeed(seed)}`}
        >
          SEED {formatSeed(seed)}
        </span>
      </header>

      <div className="px-3 pb-2.5 pt-2">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[9px] tracking-[0.2em] text-muted">RELÓGIO</p>
          <p
            role="timer"
            aria-label={`Tempo restante da raid: ${clockLabel}`}
            className={`text-xl leading-none tracking-[0.08em] ${style.value}`}
          >
            {clockLabel}
          </p>
        </div>

        {remaining !== null && (
          <div
            className="mt-1.5 h-1.5 w-full overflow-hidden bg-line"
            role="meter"
            aria-label="Tempo restante da raid"
            aria-valuemin={0}
            aria-valuemax={RAID_CONFIG.clockDefaultMs}
            aria-valuenow={Math.max(0, remaining)}
          >
            <div
              className={`h-full transition-[width] duration-150 ease-out ${style.bar}`}
              style={{ width: `${clockPercent}%` }}
            />
          </div>
        )}

        <dl className="mt-2 space-y-1 border-t border-line pt-2 text-[10px] tracking-[0.04em]">
          <Row
            label="EXTRAÇÃO"
            value={
              proximity === null ? '—' : formatProximityMeters(proximity)
            }
            tone={proximity === null ? 'text-muted' : 'text-cyan'}
            title={
              proximity === null
                ? 'Fora do raio de extração'
                : `Distância até o ponto de extração (${Math.round(proximity)} px)`
            }
          />
          <Row
            label="CANAL"
            value={channelMs === null ? '—' : `${(channelMs / 1000).toFixed(1)} s`}
            tone={channelMs === null ? 'text-muted' : 'text-amber'}
            title={
              channelMs === null
                ? 'Canal de extração inativo'
                : 'Progresso do canal de extração (3 s)'
            }
          />
        </dl>

        {channelMs !== null && (
          <div
            className="mt-1.5 h-1 w-full overflow-hidden bg-line"
            role="meter"
            aria-label="Progresso do canal de extração"
            aria-valuemin={0}
            aria-valuemax={RAID_CONFIG.extractionChannelMs}
            aria-valuenow={Math.max(0, Math.min(channelMs, RAID_CONFIG.extractionChannelMs))}
          >
            <div
              className="h-full bg-amber transition-[width] duration-150 ease-out"
              style={{ width: `${channelPercent}%` }}
            />
          </div>
        )}

        {tactical && (
          <div className="mt-2 border-t border-line pt-2">
            <p className="text-[9px] tracking-[0.2em] text-muted">KIT TÁTICO // COFRE</p>
            <dl className="mt-1 space-y-1 text-[10px] tracking-[0.04em]">
              <Row
                label="GRANADAS"
                value={tactical.grenadeCount.toString().padStart(2, '0')}
                tone={tactical.grenadeCount > 0 ? 'text-amber' : 'text-muted'}
                title="Granadas na mochila e no cinto (G para arremessar)"
              />
              <Row
                label="KEYCARD"
                value={tactical.hasKeycard ? 'PRESENTE' : 'AUSENTE'}
                tone={tactical.hasKeycard ? 'text-olive' : 'text-muted'}
                title="Cartão de acesso ao cofre; consumido ao abrir a porta"
              />
              <Row
                label="PORTA"
                value={tactical.vaultDoorOpen ? 'ABERTA' : 'TRAVADA'}
                tone={tactical.vaultDoorOpen ? 'text-cyan' : 'text-amber'}
                title="Estado da porta do cofre nesta incursão"
              />
            </dl>
          </div>
        )}
      </div>
    </aside>
  );
}
