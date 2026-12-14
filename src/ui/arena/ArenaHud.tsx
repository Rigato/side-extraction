import { formatCredits } from '../../shared/economy';
import { ITEM_DEFS } from '../../shared/items';
import type { ArenaHudState, ArenaPhase } from '../../shared/arenaMath';
import { ARENA_REWARD_INFO } from './arenaViewMath';
import { gameBus } from '../../shared/gameBus';
import { emitUiClick } from '../audio/uiSfx';
import { useArenaState } from '../hooks/useArena';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

function phaseLabel(phase: ArenaPhase): string {
  switch (phase) {
    case 'combat':
      return 'ONDA EM CURSO';
    case 'perk':
      return 'ESCOLHA DE PERK';
    case 'choice':
      return 'EXTRAIR OU PRÓXIMA ONDA';
    case 'ended':
      return 'SESSÃO ENCERRADA';
    default:
      return 'STANDBY';
  }
}

function rewardItemsLabel(state: ArenaHudState): string {
  if (state.reward.items.length === 0) {
    return 'SEM ITENS';
  }
  return state.reward.items
    .map((item) => {
      const name = ITEM_DEFS[item.defId]?.name ?? item.defId;
      return `${name} ×${item.quantity}`;
    })
    .join(' · ');
}

export interface ArenaHudProps {
  /** Override para testes/preview; padrão lê `useArenaState()`. */
  state?: ArenaHudState | null;
  className?: string;
}

/**
 * WP3.3 — HUD da Arena de Sobrevivência: onda atual, HP, inimigos restantes,
 * prêmios acumulados (CR/materiais) e botão de extrair quando disponível
 * (fase `choice`, após escolher o perk da onda).
 */
export function ArenaHud({ state: stateOverride, className }: ArenaHudProps) {
  const hookState = useArenaState();
  const presentation = usePromptPresentation();
  const state = stateOverride === undefined ? hookState : stateOverride;
  if (!state || !state.active) {
    return null;
  }

  const hpRatio =
    state.maxHp > 0 ? Math.max(0, Math.min(1, state.hp / state.maxHp)) : 0;
  const canExtract = state.phase === 'choice';

  const extractNow = () => {
    if (!canExtract) {
      return;
    }
    emitUiClick(0.8);
    gameBus.emit('cmd:extractArena', {
      seed: state.seed,
      wavesCleared: state.wavesCleared,
      kills: state.kills,
      elapsedMs: state.elapsedMs,
    });
  };

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center gap-1 p-2 ${
        className ?? ''
      }`}
    >
      <div className="tac-chassis pointer-events-auto flex max-w-[min(98vw,82rem)] flex-wrap items-center gap-1.5 px-2.5 py-1.5">
        <div className="mr-1 flex flex-col">
          <span className="text-[8px] tracking-[0.22em] text-muted">
            SIDE EXTRACTION // ARENA DE SOBREVIVÊNCIA
          </span>
          <span className="text-[10px] font-semibold tracking-[0.18em] text-amber">
            {phaseLabel(state.phase)} · SEED{' '}
            {`0x${state.seed.toString(16).toUpperCase().padStart(8, '0')}`}
          </span>
        </div>

        <span
          className="border border-rust/60 bg-rust/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-rust tabular-nums"
          title="Onda atual da Arena"
          aria-label={`Onda atual ${state.wave}`}
        >
          ONDA {state.wave.toString().padStart(2, '0')}
        </span>

        <span
          className="border border-amber/50 bg-amber/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-amber tabular-nums"
          title="Inimigos restantes (vivos + spawns telegrafados)"
        >
          INIMIGOS {state.enemiesAlive.toString().padStart(2, '0')}
        </span>

        <span
          className="border border-line/80 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-ink tabular-nums"
          title="Abates da sessão"
        >
          ABATES {state.kills.toString().padStart(2, '0')}
        </span>

        <span
          className="border border-olive/50 bg-olive/10 px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-olive tabular-nums"
          title="Créditos acumulados para extração"
        >
          PRÊMIOS {formatCredits(state.reward.credits)}
        </span>

        <span className="mx-1 hidden h-6 w-px bg-line/70 sm:block" aria-hidden />

        <div className="flex items-center gap-1.5">
          <span className="text-[9px] tracking-[0.12em] text-muted tabular-nums">
            HP {state.hp}/{state.maxHp}
          </span>
          <div
            role="progressbar"
            aria-label="HP do operador na Arena"
            aria-valuemin={0}
            aria-valuemax={state.maxHp}
            aria-valuenow={state.hp}
            className="h-2 w-24 overflow-hidden border border-rust/50 bg-void/60"
          >
            <div
              className="h-full bg-rust transition-[width]"
              style={{ width: `${Math.round(hpRatio * 100)}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          disabled={!canExtract}
          onClick={extractNow}
          title={
            canExtract
              ? `Extrair agora com ${formatCredits(state.reward.credits)} e os materiais acumulados.`
              : 'Disponível após vencer uma onda e escolher o perk.'
          }
          className={`border px-2.5 py-1.5 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
            canExtract
              ? 'border-cyan/60 bg-cyan/10 text-cyan hover:border-cyan hover:bg-cyan/20'
              : 'cursor-not-allowed border-line bg-void/30 text-muted/60'
          }`}
        >
          EXTRAIR AGORA ({formatCredits(state.reward.credits)})
        </button>
        <button
          type="button"
          aria-label="Abrir configurações"
          title={`Configurações (${presentation.label('settings')})`}
          onClick={() => {
            emitUiClick(0.4);
            toggleSettings();
          }}
          className={`border border-line/80 px-2 py-1.5 text-[9px] tracking-[0.14em] text-muted transition-colors hover:border-cyan/60 hover:text-cyan ${FOCUS_RING}`}
        >
          {presentation.label('settings')} CONFIG
        </button>
      </div>

      <div className="tac-hud pointer-events-none flex max-w-[min(96vw,82rem)] flex-wrap items-center justify-center gap-1.5 border border-line/70 bg-void/80 px-2.5 py-1 text-[9px] tracking-[0.1em] text-muted">
        <span className="text-amber/90">
          PRÊMIOS ACUMULADOS: {formatCredits(state.reward.credits)}
        </span>
        <span aria-hidden>//</span>
        <span className="text-ink/90" aria-label="Prêmios acumulados em itens">
          {rewardItemsLabel(state)}
        </span>
        {ARENA_REWARD_INFO.rareEveryWaves > 0 && (
          <>
            <span aria-hidden>//</span>
            <span className="text-rust/90">
              RARO A CADA {ARENA_REWARD_INFO.rareEveryWaves} ONDAS
            </span>
          </>
        )}
      </div>
    </div>
  );
}
