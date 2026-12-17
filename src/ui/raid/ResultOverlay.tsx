import { useSyncExternalStore } from 'react';
import type { GameEventMap } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import { ItemIcon } from '../components/ItemIcon';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  RESULT_KILLS_LABEL,
  formatElapsedMs,
  formatSeed,
  groupLostRows,
  lostTotalQuantity,
  resultCauseLabel,
  resultDeathPolicyNote,
  resultEyebrow,
  resultHeadline,
  resultKitNotice,
  resultSubheadline,
} from './resultViewMath';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const subscribeRunEnded = (onStoreChange: () => void) =>
  gameBus.on('run:ended', onStoreChange);

const getRunEndedSnapshot = (): GameEventMap['run:ended'] | null =>
  gameBus.getRunEnded();

const subscribeXpGained = (onStoreChange: () => void) =>
  gameBus.on('progression:xpGained', onStoreChange);

const getXpGainedSnapshot = (): GameEventMap['progression:xpGained'] | null =>
  gameBus.getXpGained();

export interface ResultOverlayProps {
  /**
   * Override para preview/testes. Sem ele, lê o último `run:ended` retido no
   * GameBus e acompanha atualizações (padrão de retenção do WP0).
   */
  result?: GameEventMap['run:ended'] | null;
  /**
   * WP3.2: resumo de XP/level-up. Sem override, lê o último
   * `progression:xpGained` retido no GameBus; `null`/ausente esconde a seção
   * (retrocompatível com relatórios antigos).
   */
  progression?: GameEventMap['progression:xpGained'] | null;
  className?: string;
}

function StatCell({
  label,
  value,
  tone,
  title,
}: {
  label: string;
  value: string;
  tone: string;
  title?: string;
}) {
  return (
    <div className="min-w-0 border border-line bg-void/40 px-2.5 py-2">
      <dt className="text-[8px] tracking-[0.18em] text-muted">{label}</dt>
      <dd
        className={`tac-digits mt-1 truncate text-[14px] font-semibold tracking-[0.04em] ${tone}`}
        title={title ?? value}
      >
        {value}
      </dd>
    </div>
  );
}

function StatGlyph({ kind }: { kind: 'kills' | 'time' | 'seed' }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="11"
      height="11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="square"
      className="text-muted/70"
    >
      {kind === 'kills' ? (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 2v3M8 11v3M2 8h3M11 8h3" />
        </>
      ) : kind === 'time' ? (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 4.5V8l2.5 1.5" />
        </>
      ) : (
        <>
          <path d="M3 4h10v8H3z" />
          <path d="M3 7h10M6 4v8" />
        </>
      )}
    </svg>
  );
}

/**
 * Tela de fim de run (`uiMode === 'result'`), em estilo debriefing militar.
 *
 * Mantém os contratos acessíveis (dialog, headings, regions, CTA) e acrescenta
 * a faixa diagonal industrial, stats com ícones e a lista de carga perdida com
 * a arte HD 3× de cada item. O único comando é `cmd:goToBase`.
 */
export function ResultOverlay({
  result,
  progression,
  className,
}: ResultOverlayProps) {
  const retained = useSyncExternalStore(
    subscribeRunEnded,
    getRunEndedSnapshot,
    getRunEndedSnapshot,
  );
  const retainedXp = useSyncExternalStore(
    subscribeXpGained,
    getXpGainedSnapshot,
    getXpGainedSnapshot,
  );
  const payload = result === undefined ? retained : result;
  const xpSummary = progression === undefined ? retainedXp : progression;
  const dialogRef = useFocusTrap<HTMLElement>();

  if (!payload) {
    return (
      <div
        className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 ${
          className ?? ''
        }`}
      >
        <TerminalFrame
          frameRef={dialogRef}
          role="dialog"
          ariaModal
          ariaLabel="Resultado da incursão"
          ariaBusy
          accent="cyan"
          eyebrow="SIDE EXTRACTION // RESULTADO"
          title="AGUARDANDO RELATÓRIO"
          className="w-full max-h-[92dvh] max-w-[30rem]"
          bodyClassName="p-6 text-center"
        >
          <p
            role="status"
            className="text-[11px] tracking-[0.3em] text-cyan motion-safe:animate-pulse"
          >
            AGUARDANDO RESULTADO...
          </p>
          <p className="mt-2 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
            O relatório é publicado pelo setor quando a incursão termina.
          </p>
        </TerminalFrame>
      </div>
    );
  }

  const { outcome, cause, stats } = payload;
  const extracted = outcome === 'extracted';
  const accent = extracted ? 'text-cyan' : 'text-rust';
  const accentBorder = extracted ? 'border-cyan/45' : 'border-rust/55';
  const accentSurface = extracted ? 'bg-cyan/[0.06]' : 'bg-rust/[0.06]';
  const lostRows = groupLostRows(stats.lost);
  const lostTotal = lostTotalQuantity(stats.lost);
  const kitNotice = resultKitNotice(cause);
  const deathPolicyNote = resultDeathPolicyNote(cause);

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
        ariaLabel="Resultado da incursão"
        accent={extracted ? 'cyan' : 'rust'}
        eyebrow="SIDE EXTRACTION // DEBRIEFING"
        title={resultHeadline(outcome)}
        subtitle={resultSubheadline(cause)}
        badges={
          <>
            <TerminalBadge tone={extracted ? 'cyan' : 'rust'}>
              {resultCauseLabel(cause)}
            </TerminalBadge>
            <TerminalBadge tone="ink">SEED {formatSeed(stats.seed)}</TerminalBadge>
          </>
        }
        headerClassName={`${accentSurface} tac-hazard`}
        className="w-full max-h-[92dvh] max-w-[40rem]"
        bodyClassName="p-4"
        footer={
          <>
            <button
              type="button"
              onClick={() => gameBus.emit('cmd:goToBase', undefined)}
              className={`w-full border border-amber/70 bg-amber/15 px-4 py-3 text-[11px] font-semibold tracking-[0.26em] text-amber transition-colors hover:border-amber hover:bg-amber/25 ${FOCUS_RING}`}
            >
              IR PARA A BASE
            </button>
            <p className="mt-2 text-center text-[8px] leading-relaxed tracking-[0.12em] text-muted/85">
              REARME NO ABRIGO E ESCOLHA O QUE LEVAR NA PRÓXIMA INCURSÃO
            </p>
          </>
        }
      >
        <p className={`text-[9px] tracking-[0.3em] ${accent}`}>
          {resultEyebrow(outcome)}
        </p>

        <dl className="mt-2 grid grid-cols-3 gap-2">
          <StatCell
            label={RESULT_KILLS_LABEL}
            value={stats.kills.toString().padStart(2, '0')}
            tone={stats.kills > 0 ? 'text-amber' : 'text-ink'}
            title={`${stats.kills} baixas no setor`}
          />
          <StatCell
            label="TEMPO"
            value={formatElapsedMs(stats.elapsedMs)}
            tone="text-ink"
            title="Tempo de incursão (mm:ss)"
          />
          <StatCell
            label="SEED"
            value={formatSeed(stats.seed)}
            tone="text-cyan"
            title={`Seed decimal ${stats.seed}`}
          />
        </dl>

        <div className="mt-2 flex items-center gap-3 border-b border-line/70 pb-1 text-[8px] tracking-[0.14em] text-muted/75">
          <span className="flex items-center gap-1">
            <StatGlyph kind="kills" /> BAIXAS
          </span>
          <span className="flex items-center gap-1">
            <StatGlyph kind="time" /> TEMPO
          </span>
          <span className="flex items-center gap-1">
            <StatGlyph kind="seed" /> SEED
          </span>
        </div>

        {deathPolicyNote && (
          <section
            className="mt-3 border border-amber/40 bg-amber/[0.04]"
            aria-label="Política de morte"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber/25 px-3 py-1.5">
              <p className="text-[9px] tracking-[0.2em] text-amber">
                POLÍTICA DE MORTE // PERDAS E DANOS
              </p>
              <span className="text-[8px] tracking-[0.12em] text-amber/85">
                MOCHILA / CINTO SEMPRE PERDIDOS
              </span>
            </header>
            <p className="px-3 py-2 text-[8px] leading-relaxed tracking-[0.08em] text-muted">
              {deathPolicyNote}
            </p>
          </section>
        )}

        {xpSummary && (
          <section
            className="mt-3 border border-amber/45 bg-amber/[0.05]"
            aria-label="Progressão"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber/30 px-3 py-1.5">
              <p className="text-[9px] tracking-[0.2em] text-amber">
                PROGRESSÃO // EXPERIÊNCIA
              </p>
              <span
                className={`border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${
                  xpSummary.leveledUp
                    ? 'border-amber/70 bg-amber/15 text-amber'
                    : 'border-line/70 text-muted'
                }`}
              >
                {xpSummary.leveledUp
                  ? `LEVEL UP · NÍVEL ${xpSummary.levelAfter}`
                  : `NÍVEL ${xpSummary.levelAfter}`}
              </span>
            </header>
            <dl className="grid grid-cols-3 gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">XP GANHO</dt>
                <dd className="tac-digits mt-0.5 text-[18px] font-bold text-amber">
                  +{xpSummary.xp}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">NÍVEL</dt>
                <dd className="tac-digits mt-0.5 text-[14px] text-ink">
                  {xpSummary.leveledUp
                    ? `${xpSummary.levelBefore} → ${xpSummary.levelAfter}`
                    : xpSummary.levelAfter}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">PONTOS</dt>
                <dd className="tac-digits mt-0.5 text-[14px] text-cyan">
                  +{xpSummary.pointsGained}
                </dd>
              </div>
            </dl>
            {xpSummary.leveledUp && xpSummary.pointsGained > 0 && (
              <p className="border-t border-amber/20 px-3 py-2 text-[8px] leading-relaxed tracking-[0.1em] text-cyan">
                NOVO NÍVEL — +{xpSummary.pointsGained} PONTO
                {xpSummary.pointsGained === 1 ? '' : 'S'} DE TALENTO DISPONÍVEL NO ABRIGO.
              </p>
            )}
          </section>
        )}

        {stats.carried && (
          <section
            className="mt-3 border border-cyan/40 bg-cyan/[0.04]"
            aria-label="Carga preservada"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan/30 px-3 py-1.5">
              <p className="text-[9px] tracking-[0.2em] text-cyan">
                CARGA // PRESERVADA
              </p>
              <span className="text-[8px] tracking-[0.12em] text-cyan/85">
                SEGUE COM VOCÊ
              </span>
            </header>
            <dl className="grid grid-cols-3 gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">ITENS</dt>
                <dd className="tac-digits mt-0.5 text-[18px] font-bold text-ink">
                  {stats.carried.itemCount.toString()}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">PESO</dt>
                <dd className="tac-digits mt-0.5 text-[14px] text-ink">
                  {stats.carried.weightKg.toFixed(1)} KG
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[8px] tracking-[0.18em] text-muted">VALOR</dt>
                <dd className="tac-digits mt-0.5 text-[20px] font-bold text-amber">
                  {Math.round(stats.carried.value)}
                  <span className="ml-1 text-[10px] font-normal text-amber/80">CR</span>
                </dd>
              </div>
            </dl>
            {stats.carried.itemCount === 0 && (
              <p className="border-t border-cyan/20 px-3 py-2 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
                MOCHILA VAZIA — NADA FOI CARREGADO PARA FORA DO SETOR.
              </p>
            )}
          </section>
        )}

        {stats.lost && (
          <section
            className="mt-3 border border-rust/45 bg-rust/[0.04]"
            aria-label="Carga perdida"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rust/30 px-3 py-1.5">
              <p className="text-[9px] tracking-[0.2em] text-rust">
                CARGA // PERDIDA
              </p>
              <span className="text-[8px] tracking-[0.12em] text-rust/85">
                {lostRows.length} TIPO{lostRows.length === 1 ? '' : 'S'} · ×
                {lostTotal}
              </span>
            </header>

            {lostRows.length === 0 ? (
              <p className="px-3 py-3 text-center text-[9px] tracking-[0.16em] text-muted">
                NENHUM ITEM REGISTRADO
              </p>
            ) : (
              <ul className="max-h-44 overflow-y-auto px-2 py-1">
                {lostRows.map((row) => (
                  <li
                    key={row.defId}
                    className="flex items-center gap-2 border-b border-rust/15 py-1.5 last:border-b-0"
                    title={`${row.name} · ${row.defId}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-rust/25 bg-void/50">
                      <ItemIcon defId={row.defId} size={26} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[10px] tracking-[0.04em] text-ink">
                        {row.name}
                      </span>
                      <span className="block truncate text-[8px] tracking-[0.08em] text-muted/75">
                        {row.defId}
                      </span>
                    </span>
                    <span className="shrink-0 border border-rust/45 px-1.5 py-0.5 text-[9px] tabular-nums tracking-[0.08em] text-rust">
                      ×{row.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {kitNotice && (
              <p className="border-t border-rust/20 px-3 py-2 text-[8px] leading-relaxed tracking-[0.12em] text-olive">
                {kitNotice}
              </p>
            )}
          </section>
        )}

        {!stats.carried && !stats.lost && (
          <div className="mt-3 border border-dashed border-line px-3 py-5 text-center">
            <p className="text-[9px] tracking-[0.16em] text-muted">
              SEM REGISTRO DE CARGA
            </p>
            <p className="mt-1.5 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
              A mochila estava vazia no fim da incursão.
            </p>
          </div>
        )}

        {kitNotice && !stats.lost && (
          <p className="mt-3 border border-dashed border-olive/40 px-3 py-2 text-center text-[8px] tracking-[0.12em] text-olive">
            {kitNotice}
          </p>
        )}
      </TerminalFrame>
    </div>
  );
}
