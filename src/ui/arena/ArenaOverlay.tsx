import { formatCredits } from '../../shared/economy';
import { ITEM_DEFS } from '../../shared/items';
import {
  ARENA_PERKS,
  getArenaPerk,
  type ArenaEndedPayload,
  type ArenaHudState,
  type ArenaPerkId,
  type ArenaReward,
} from '../../shared/arenaMath';
import { gameBus } from '../../shared/gameBus';
import { emitUiClick } from '../audio/uiSfx';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useArenaEnded, useArenaState } from '../hooks/useArena';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { formatArenaElapsed } from './arenaViewMath';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const PRIMARY_ACTION = `border border-amber/70 bg-amber/15 px-4 py-2.5 text-[11px] font-semibold tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/25 ${FOCUS_RING}`;

const SECONDARY_ACTION = `border px-4 py-2.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING}`;

function rewardItemsText(reward: ArenaReward): string {
  if (reward.items.length === 0) {
    return 'Nenhum item material acumulado.';
  }
  return reward.items
    .map((item) => {
      const name = ITEM_DEFS[item.defId]?.name ?? item.defId;
      return `${name} ×${item.quantity}`;
    })
    .join(' · ');
}

function RewardSummary({
  reward,
  label,
  tone = 'amber',
}: {
  reward: ArenaReward;
  label: string;
  tone?: 'amber' | 'cyan' | 'rust';
}) {
  const text = tone === 'rust' ? 'text-rust' : tone === 'cyan' ? 'text-cyan' : 'text-amber';
  return (
    <section
      aria-label={label}
      className="mt-3 border border-line/70 bg-void/45 px-3 py-2.5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-1.5">
        <p className={`text-[9px] tracking-[0.2em] ${text}`}>{label}</p>
        <span className={`tac-digits text-[14px] font-semibold ${text}`}>
          {formatCredits(reward.credits)}
        </span>
      </header>
      <p className="mt-1.5 text-[9px] leading-relaxed tracking-[0.08em] text-ink/90">
        {rewardItemsText(reward)}
      </p>
    </section>
  );
}

export interface ArenaOverlayProps {
  /** Override para testes/preview; padrão lê `useArenaState()`. */
  state?: ArenaHudState | null;
  /** Override do relatório final; padrão lê `useArenaEnded()`. */
  ended?: ArenaEndedPayload | null;
  className?: string;
}

/**
 * WP3.3 — modais da Arena de Sobrevivência:
 * - `perk`: escolha 1 entre 3 perks roguelike (válidos só na sessão);
 * - `choice`: extrair agora com recompensas vs. próxima onda (risco maior);
 * - `ended`: resumo final (extração creditada ou morte com equipamento
 *   preservado e prêmios não extraídos perdidos).
 */
export function ArenaOverlay({
  state: stateOverride,
  ended: endedOverride,
  className,
}: ArenaOverlayProps) {
  const hookState = useArenaState();
  const hookEnded = useArenaEnded();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const ended = endedOverride === undefined ? hookEnded : endedOverride;
  const dialogRef = useFocusTrap<HTMLElement>();

  if (
    !state ||
    !state.active ||
    (state.phase !== 'perk' &&
      state.phase !== 'choice' &&
      state.phase !== 'ended')
  ) {
    return null;
  }

  if (state.phase === 'perk') {
    const choices = state.perkChoices;
    return (
      <div
        className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/85 p-2 md:p-3 ${
          className ?? ''
        }`}
      >
        <TerminalFrame
          frameRef={dialogRef}
          role="dialog"
          ariaModal
          ariaLabel="Escolha de perk da Arena"
          accent="amber"
          eyebrow="SIDE EXTRACTION // ARENA // PERK ROGUELIKE"
          title="ESCOLHA DE PERK // 1 DE 3"
          subtitle={`ONDA ${state.wavesCleared.toString().padStart(2, '0')} VENCIDA · EFEITOS VÁLIDOS APENAS NESTA SESSÃO`}
          badges={
            <>
              <TerminalBadge tone="amber">
                ONDA {state.wave.toString().padStart(2, '0')}
              </TerminalBadge>
              <TerminalBadge tone="ink">
                PRÊMIOS {formatCredits(state.reward.credits)}
              </TerminalBadge>
            </>
          }
          className="w-full max-h-[92dvh] max-w-[44rem]"
          bodyClassName="p-3"
        >
          <p className="text-[9px] leading-relaxed tracking-[0.08em] text-muted">
            ESCOLHA 1 PERK PARA A SESSÃO ATUAL. APÓS A ESCOLHA, VOCÊ PODERÁ
            EXTRAIR AGORA OU ENCARAR A PRÓXIMA ONDA.
          </p>
          {choices.length === 0 ? (
            <p className="mt-4 border border-dashed border-line px-3 py-4 text-center text-[10px] tracking-[0.14em] text-muted">
              NENHUM PERK DISPONÍVEL — TODOS OS PERKS JÁ ESTÃO NO TETO.
            </p>
          ) : (
            <div
              role="group"
              aria-label="Perks disponíveis"
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              {choices.map((perkId) => {
                const def = getArenaPerk(perkId);
                if (!def) {
                  return null;
                }
                const stacks = state.perkCounts[perkId] ?? 0;
                return (
                  <button
                    key={perkId}
                    type="button"
                    data-perk={perkId}
                    onClick={() => {
                      emitUiClick(0.7);
                      gameBus.emit('cmd:chooseArenaPerk', { perkId });
                    }}
                    title={`Escolher ${def.name}: ${def.description}`}
                    className={`flex min-h-[7.5rem] flex-col items-start justify-between border border-amber/55 bg-amber/[0.06] p-2.5 text-left transition-colors hover:border-amber hover:bg-amber/15 ${FOCUS_RING}`}
                  >
                    <span className="text-[10px] font-semibold tracking-[0.1em] text-amber">
                      {def.name}
                    </span>
                    <span className="mt-1 block text-[9px] leading-relaxed tracking-[0.04em] text-ink/90">
                      {def.description}
                    </span>
                    <span className="mt-2 text-[8px] tracking-[0.14em] text-muted">
                      ACÚMULO {stacks}/{def.maxStacks}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </TerminalFrame>
      </div>
    );
  }

  if (state.phase === 'choice') {
    const extract = () => {
      emitUiClick(0.8);
      gameBus.emit('cmd:extractArena', {
        seed: state.seed,
        wavesCleared: state.wavesCleared,
        kills: state.kills,
        elapsedMs: state.elapsedMs,
      });
    };
    const nextWave = () => {
      emitUiClick(0.7);
      gameBus.emit('cmd:nextArenaWave', undefined);
    };

    return (
      <div
        className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/85 p-2 md:p-3 ${
          className ?? ''
        }`}
      >
        <TerminalFrame
          frameRef={dialogRef}
          role="dialog"
          ariaModal
          ariaLabel="Extrair ou próxima onda"
          accent="cyan"
          eyebrow="SIDE EXTRACTION // ARENA // EXTRAÇÃO"
          title="EXTRAIR OU CONTINUAR?"
          subtitle={`${state.wavesCleared} ONDA(S) VENCIDA(S) · PRÊMIOS ACUMULADOS PRONTOS PARA EXTRAÇÃO`}
          badges={
            <>
              <TerminalBadge tone="cyan">
                ONDA {state.wave.toString().padStart(2, '0')}
              </TerminalBadge>
              <TerminalBadge tone="amber">
                {formatCredits(state.reward.credits)}
              </TerminalBadge>
            </>
          }
          className="w-full max-h-[92dvh] max-w-[40rem]"
          bodyClassName="p-4"
          footer={
            <p className="text-[8px] leading-relaxed tracking-[0.1em] text-muted/85">
              EXTRAIR CREDITA CR + MATERIAIS NA STASH (FALLBACK MOCHILA) E XP DE
              ONDAS. CONTINUAR AUMENTA O PRÊMIO E O RISCO: NA MORTE, APENAS OS
              PRÊMIOS NÃO EXTRAÍDOS SE PERDEM — EQUIPAMENTO E STASH SÃO
              PRESERVADOS.
            </p>
          }
        >
          <RewardSummary
            reward={state.reward}
            label="PRÊMIOS ACUMULADOS // EXTRAÇÃO GARANTIDA"
            tone="cyan"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            {state.perkChoices.length === 0 &&
              ARENA_PERKS.length > 0 &&
              Object.keys(state.perkCounts).length > 0 && (
                <div className="flex w-full flex-wrap gap-1.5">
                  {ARENA_PERKS.filter(
                    (perk) => (state.perkCounts[perk.id] ?? 0) > 0,
                  ).map((perk) => (
                    <span
                      key={perk.id}
                      className="border border-amber/40 px-1.5 py-0.5 text-[8px] tracking-[0.1em] text-amber/90"
                    >
                      {perk.name} ×{state.perkCounts[perk.id] ?? 0}
                    </span>
                  ))}
                </div>
              )}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" onClick={extract} className={PRIMARY_ACTION}>
              EXTRAIR AGORA COM RECOMPENSAS
            </button>
            <button
              type="button"
              onClick={nextWave}
              className={`${SECONDARY_ACTION} border-rust/60 bg-rust/10 text-rust hover:border-rust hover:bg-rust/20`}
            >
              PRÓXIMA ONDA
            </button>
          </div>
        </TerminalFrame>
      </div>
    );
  }

  // phase === 'ended'
  const extracted = (ended?.outcome ?? state.outcome) === 'extracted';
  const xpSummary = ended?.xpSummary ?? null;
  const reward = ended?.reward ?? state.reward;
  const wavesCleared = ended?.wavesCleared ?? state.wavesCleared;
  const kills = ended?.kills ?? state.kills;
  const elapsedMs = ended?.elapsedMs ?? state.elapsedMs;

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-2 md:p-3 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel="Resultado da Arena"
        accent={extracted ? 'cyan' : 'rust'}
        eyebrow="SIDE EXTRACTION // ARENA // DEBRIEFING"
        title={extracted ? 'ARENA EXTRAÍDA' : 'OPERADOR CAIU NA ARENA'}
        subtitle={
          extracted
            ? 'PRÊMIOS CREDITADOS NA STASH — SESSÃO ENCERRADA COM SEGURANÇA'
            : 'EQUIPAMENTO E STASH PRESERVADOS — PRÊMIOS NÃO EXTRAÍDOS PERDIDOS'
        }
        badges={
          <>
            <TerminalBadge tone={extracted ? 'cyan' : 'rust'}>
              {extracted ? 'EXTRAÍDO' : 'MORTO NA ARENA'}
            </TerminalBadge>
            <TerminalBadge tone="ink">
              {wavesCleared} ONDA(S)
            </TerminalBadge>
          </>
        }
        className="w-full max-h-[92dvh] max-w-[40rem]"
        bodyClassName="p-4"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                emitUiClick(0.7);
                gameBus.emit('cmd:goToBase', undefined);
              }}
              className={`w-full ${PRIMARY_ACTION}`}
            >
              VOLTAR À BASE
            </button>
            <p className="mt-2 text-center text-[8px] leading-relaxed tracking-[0.12em] text-muted/85">
              O PASSE DA ARENA JÁ FOI CONSUMIDO NA ENTRADA. EQUIPAMENTO E STASH
              PERMANECEM INTACTOS; SÓ OS PRÊMIOS NÃO EXTRAÍDOS SE PERDEM.
            </p>
          </>
        }
      >
        <dl className="grid grid-cols-3 gap-2">
          <div className="border border-line bg-void/40 px-2.5 py-2">
            <dt className="text-[8px] tracking-[0.18em] text-muted">ONDAS</dt>
            <dd className="tac-digits mt-1 text-[16px] font-semibold text-amber">
              {wavesCleared.toString().padStart(2, '0')}
            </dd>
          </div>
          <div className="border border-line bg-void/40 px-2.5 py-2">
            <dt className="text-[8px] tracking-[0.18em] text-muted">ABATES</dt>
            <dd className="tac-digits mt-1 text-[16px] font-semibold text-ink">
              {kills.toString().padStart(2, '0')}
            </dd>
          </div>
          <div className="border border-line bg-void/40 px-2.5 py-2">
            <dt className="text-[8px] tracking-[0.18em] text-muted">TEMPO</dt>
            <dd className="tac-digits mt-1 text-[16px] font-semibold text-cyan">
              {formatArenaElapsed(elapsedMs)}
            </dd>
          </div>
        </dl>

        <RewardSummary
          reward={reward}
          label={
            extracted
              ? 'PRÊMIOS // CREDITADOS'
              : 'PRÊMIOS // NÃO EXTRAÍDOS (PERDIDOS)'
          }
          tone={extracted ? 'amber' : 'rust'}
        />

        {ended?.granted && ended.granted.convertedCredits > 0 && (
          <p className="mt-2 border border-amber/35 px-2.5 py-1.5 text-[8px] leading-relaxed tracking-[0.08em] text-amber">
            SEM ESPAÇO NA STASH/MOCHILA: ITENS EXCEDENTES CONVERTIDOS EM{' '}
            {formatCredits(ended.granted.convertedCredits)}.
          </p>
        )}

        {xpSummary && (
          <section
            aria-label="Progressão da Arena"
            className="mt-3 border border-amber/45 bg-amber/[0.05] px-3 py-2.5"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber/30 pb-1.5">
              <p className="text-[9px] tracking-[0.2em] text-amber">
                PROGRESSÃO // XP DE ONDAS
              </p>
              <span className="text-[8px] tracking-[0.12em] text-cyan">
                {xpSummary.leveledUp
                  ? `LEVEL UP · NÍVEL ${xpSummary.levelAfter}`
                  : `NÍVEL ${xpSummary.levelAfter}`}
              </span>
            </header>
            <dl className="mt-2 grid grid-cols-3 gap-2">
              <div>
                <dt className="text-[8px] tracking-[0.18em] text-muted">
                  XP GANHO
                </dt>
                <dd className="tac-digits text-[16px] font-bold text-amber">
                  +{ended?.xp ?? xpSummary.xp}
                </dd>
              </div>
              <div>
                <dt className="text-[8px] tracking-[0.18em] text-muted">
                  NÍVEL
                </dt>
                <dd className="tac-digits text-[13px] text-ink">
                  {xpSummary.leveledUp
                    ? `${xpSummary.levelBefore} → ${xpSummary.levelAfter}`
                    : xpSummary.levelAfter}
                </dd>
              </div>
              <div>
                <dt className="text-[8px] tracking-[0.18em] text-muted">
                  PONTOS
                </dt>
                <dd className="tac-digits text-[13px] text-cyan">
                  +{xpSummary.pointsGained}
                </dd>
              </div>
            </dl>
          </section>
        )}
      </TerminalFrame>
    </div>
  );
}

/** Lista estável para futuros filtros de UI (mantida exportada para testes). */
export const ARENA_PERK_ORDER: readonly ArenaPerkId[] = ARENA_PERKS.map(
  (perk) => perk.id,
);
