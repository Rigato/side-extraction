import { useSyncExternalStore } from 'react';
import { DEFAULT_BIOME, getBiomeDefinition } from '../../shared/biomes';
import { gameBus } from '../../shared/gameBus';
import {
  dangerPhaseTuning,
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import { RAID_CONFIG } from '../../shared/raid';
import {
  EXTRACTION_ALARM_LABEL,
  EXTRACTION_SILENT_LOCKED_LABEL,
  EXTRACTION_SILENT_READY_LABEL,
  type SilentExtractionStatePayload,
} from '../../shared/silentExtractionMath';
import type { RunState, TacticalHudState } from '../../shared/state';
import { SegmentedBar } from '../components/SegmentedBar';
import { useGameState } from '../hooks/useGameState';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';
import { emitUiClick } from '../audio/uiSfx';
import { BossHealthBar } from './BossHealthBar';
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

/** Chip de risco por fase de perigo (WP1.2). */
const DANGER_PHASE_STYLE: Record<DangerPhase, string> = {
  1: 'border-cyan/40 text-cyan/90',
  2: 'border-amber/55 text-amber',
  3: 'border-rust/70 text-rust animate-rust-pulse',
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

const subscribeSilentExtraction = (onStoreChange: () => void) =>
  gameBus.on('silentExtraction:state', onStoreChange);
const getSilentExtractionSnapshot = (): SilentExtractionStatePayload | null =>
  gameBus.getSilentExtractionState();

/** WP4.11: status retido da saída silenciosa (trancada/liberada + dica). */
function useSilentExtraction(): SilentExtractionStatePayload | null {
  return useSyncExternalStore(
    subscribeSilentExtraction,
    getSilentExtractionSnapshot,
    getSilentExtractionSnapshot,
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

/** Triângulo de alerta do aviso de patrulha hostil. */
function AlertGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="10"
      height="10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M8 2.5 14 13H2L8 2.5Z" />
      <path d="M8 6.2v3.1" />
      <circle cx="8" cy="11.1" r="0.6" fill="currentColor" stroke="none" />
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
  const silentExtractionEvent = useSilentExtraction();
  const presentation = usePromptPresentation();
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

  const biome = getBiomeDefinition(run.biome ?? DEFAULT_BIOME);
  const phase = normalizeDangerPhase(run.dangerPhase);
  const phaseTuning = dangerPhaseTuning(phase);
  const frameBorder = phase === 3 ? 'border-rust/70' : style.border;

  const proximity = run.extractionProximity;
  const channelMs = run.extractionChannelMs ?? null;
  const channelSeconds = channelMs === null ? null : (channelMs / 1000).toFixed(1);
  const extraction = run.extraction ?? null;
  const extractionPhase = extraction?.phase ?? null;
  const alarmExtraction = extraction?.variant === 'alarm' ? extraction : null;
  const silentExtraction =
    extraction?.variant === 'silent' ? extraction : null;
  const silentState: SilentExtractionStatePayload | null =
    silentExtractionEvent ??
    (silentExtraction
      ? {
          extractionId: silentExtraction.id,
          kind: silentExtraction.triggerKind ?? 'lever',
          lockState: silentExtraction.lockState ?? 'ready',
          hint: silentExtraction.hint ?? '',
        }
      : null);
  const extractionCountdown =
    extraction === null
      ? null
      : extraction.phase === 'alarm'
        ? `${Math.ceil(Math.max(0, extraction.remainingMs) / 1000)}s`
        : `${(Math.max(0, extraction.remainingMs) / 1000).toFixed(1)}s`;
  const extractionLabel =
    extractionPhase === 'alarm'
      ? 'SINALIZADOR ATIVO'
      : extractionPhase === 'ready'
        ? 'EXTRAÇÃO LIBERADA'
        : extractionPhase === 'boarding'
          ? 'EMBARQUE EM CURSO'
          : null;
  const extractionTone =
    extractionPhase === 'ready'
      ? 'text-cyan'
      : extractionPhase === 'alarm'
        ? 'text-amber'
        : 'text-ink';
  const extractionBorder =
    extractionPhase === 'ready'
      ? 'border-cyan/55'
      : 'border-amber/60';

  return (
    <>
    <aside
      aria-label="Telemetria da raid"
      className={`tac-hud tac-topline pointer-events-auto absolute left-1/2 top-4 w-[17.5rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 border ${frameBorder} px-3 py-2 sm:w-[19.5rem] ${className ?? ''}`}
    >
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-0.5 ${
          phase === 3 || tone === 'critical'
            ? 'bg-rust/80 animate-rust-pulse'
            : tone === 'warn' || phase === 2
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
          {alarmExtraction !== null ? (
            <span
              className={`border px-1.5 py-0.5 text-[8px] tracking-[0.16em] ${
                alarmExtraction.phase === 'ready'
                  ? 'border-cyan/60 bg-cyan/10 text-cyan'
                  : 'border-amber/70 bg-amber/10 text-amber animate-rust-pulse'
              }`}
              title={`Sinalizador de extração: ${extractionLabel ?? ''}`}
            >
              {alarmExtraction.phase === 'alarm'
                ? `ALARME ${extractionCountdown ?? ''}`
                : alarmExtraction.phase === 'ready'
                  ? 'EMBARCAR'
                  : `EMBARQUE ${extractionCountdown ?? ''}`}
            </span>
          ) : channelSeconds !== null ? (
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
            <span
              className={`border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${DANGER_PHASE_STYLE[phase]}`}
              title={`Fase de perigo ${phase} de 3 — ${phaseTuning.label}`}
              aria-label={`Fase de perigo ${phase} de 3: ${phaseTuning.label}`}
            >
              RISCO {phase} · {phaseTuning.shortLabel}
            </span>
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
              className="border border-cyan/35 px-1.5 py-0.5 text-[8px] uppercase tracking-[0.12em] text-cyan/85"
              title={`Bioma da incursão: ${biome.name} — ${biome.subtitle}`}
              aria-label={`Bioma da incursão: ${biome.name}`}
            >
              {biome.name}
            </span>
            <span
              className="border border-line/80 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-muted"
              title={`Semente ${formatSeed(seed)}`}
            >
              SEED {formatSeed(seed)}
            </span>
            <button
              type="button"
              aria-label="Abrir configurações"
              title={`Configurações (${presentation.label('settings')})`}
              onClick={() => {
                emitUiClick(0.4);
                toggleSettings();
              }}
              className="border border-line/80 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-muted transition-colors hover:border-cyan/60 hover:text-cyan focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
            >
              {presentation.label('settings')} CFG
            </button>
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

      {alarmExtraction !== null && extractionLabel !== null && (
        <div
          className={`mt-1.5 border-t ${extractionBorder} pt-1.5`}
          role="group"
          aria-label={`Extração por sinalizador: ${extractionLabel}`}
        >
          <p className="mb-1 text-[8px] tracking-[0.14em] text-amber/90">
            {EXTRACTION_ALARM_LABEL}
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <span
              role="status"
              aria-live="polite"
              className={`text-[9px] tracking-[0.18em] ${extractionTone}`}
            >
              {extractionLabel}
            </span>
            <span
              className={`tac-digits text-[11px] font-bold ${extractionTone}`}
              aria-label={
                alarmExtraction.phase === 'ready'
                  ? 'Extração liberada: entre na zona'
                  : `Tempo restante ${extractionCountdown ?? ''}`
              }
            >
              {alarmExtraction.phase === 'ready'
                ? 'ZONA'
                : extractionCountdown}
            </span>
          </div>

          <SegmentedBar
            className="mt-1"
            bare
            size="sm"
            segments={14}
            tone={alarmExtraction.phase === 'ready' ? 'cyan' : 'amber'}
            value={alarmExtraction.progress * 100}
            max={100}
            pulse={alarmExtraction.phase === 'alarm'}
            ariaLabel={`Progresso do sinalizador de extração: ${Math.round(
              alarmExtraction.progress * 100,
            )}%`}
          />

          {alarmExtraction.hostileWarning && (
            <p
              className="mt-1 flex items-center gap-1 text-[8px] tracking-[0.14em] text-rust"
              role="status"
              aria-live="polite"
            >
              <AlertGlyph />
              PATRULHA HOSTIL
              {alarmExtraction.reinforcementWave > 0
                ? ` · ONDA ${alarmExtraction.reinforcementWave}`
                : ''}
            </p>
          )}
        </div>
      )}

      {silentState !== null && (
        <div
          className={`mt-1.5 border-t pt-1.5 ${
            silentState.lockState === 'ready'
              ? 'border-cyan/55'
              : 'border-line/80'
          }`}
          role="group"
          aria-label={`Extração silenciosa: ${
            silentState.lockState === 'ready'
              ? EXTRACTION_SILENT_READY_LABEL
              : EXTRACTION_SILENT_LOCKED_LABEL
          }`}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span
              role="status"
              aria-live="polite"
              className={`text-[9px] tracking-[0.16em] ${
                silentState.lockState === 'ready'
                  ? 'text-cyan'
                  : 'text-muted'
              }`}
            >
              {silentState.lockState === 'ready'
                ? EXTRACTION_SILENT_READY_LABEL
                : EXTRACTION_SILENT_LOCKED_LABEL}
            </span>
            <span
              className={`border px-1 py-0 text-[8px] tracking-[0.12em] ${
                silentState.lockState === 'ready'
                  ? 'border-cyan/55 text-cyan'
                  : 'border-line/80 text-muted/80'
              }`}
            >
              {silentState.lockState === 'ready' ? 'PRONTA' : 'TRAVADA'}
            </span>
          </div>
          {silentState.lockState === 'locked' && silentState.hint.length > 0 && (
            <p
              className="mt-1 text-[8px] leading-snug tracking-[0.08em] text-amber/90"
              role="note"
            >
              {silentState.hint}
            </p>
          )}
        </div>
      )}

      {channelMs !== null && alarmExtraction === null && (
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
    <BossHealthBar boss={run.boss ?? null} />
    </>
  );
}
