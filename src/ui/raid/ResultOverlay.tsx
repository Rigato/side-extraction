import { useSyncExternalStore } from 'react';
import type { GameEventMap } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  RESULT_KILLS_LABEL,
  formatElapsedMs,
  formatSeed,
  groupLostRows,
  lostTotalQuantity,
  resultCauseLabel,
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

export interface ResultOverlayProps {
  /**
   * Override para preview/testes. Sem ele, lê o último `run:ended` retido no
   * GameBus e acompanha atualizações (padrão de retenção do WP0).
   */
  result?: GameEventMap['run:ended'] | null;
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
        className={`mt-1 truncate text-[13px] tracking-[0.06em] ${tone}`}
        title={title ?? value}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Tela de fim de run (`uiMode === 'result'`).
 *
 * A montagem é do WP7 em `App.tsx`; o componente lê o evento retido e assina
 * `run:ended` para atualizações ao vivo. Não importa Phaser nem cenas: o
 * único comando é `cmd:goToBase`, tratado pela cena/sistema no WP7.
 */
export function ResultOverlay({ result, className }: ResultOverlayProps) {
  const retained = useSyncExternalStore(
    subscribeRunEnded,
    getRunEndedSnapshot,
    getRunEndedSnapshot,
  );
  const payload = result === undefined ? retained : result;
  const dialogRef = useFocusTrap<HTMLElement>();

  if (!payload) {
    return (
      <div
        className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 ${
          className ?? ''
        }`}
      >
        <section
          ref={dialogRef}
          className="pointer-events-auto w-full max-w-[30rem] border border-line bg-panel/95 p-6 text-center shadow-[0_0_0_1px_rgba(8,10,9,0.8),0_24px_80px_rgba(0,0,0,0.65)]"
          role="dialog"
          aria-modal="true"
          aria-label="Resultado da incursão"
          aria-busy="true"
        >
          <p className="text-[10px] tracking-[0.26em] text-muted">
            SIDE EXTRACTION // RESULTADO
          </p>
          <p
            role="status"
            className="mt-4 text-[11px] tracking-[0.3em] text-cyan motion-safe:animate-pulse"
          >
            AGUARDANDO RESULTADO...
          </p>
          <p className="mt-2 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
            O relatório é publicado pelo setor quando a incursão termina.
          </p>
        </section>
      </div>
    );
  }

  const { outcome, cause, stats } = payload;
  const extracted = outcome === 'extracted';
  const accent = extracted ? 'text-cyan' : 'text-rust';
  const accentBorder = extracted ? 'border-cyan/45' : 'border-rust/55';
  const accentSurface = extracted ? 'bg-cyan/[0.04]' : 'bg-rust/[0.04]';
  const lostRows = groupLostRows(stats.lost);
  const lostTotal = lostTotalQuantity(stats.lost);
  const kitNotice = resultKitNotice(cause);

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
        ref={dialogRef}
        className="pointer-events-auto flex max-h-full w-full max-w-[38rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.8),0_24px_80px_rgba(0,0,0,0.65)]"
        role="dialog"
        aria-modal="true"
        aria-label="Resultado da incursão"
      >
        <header
          className={`border-b px-5 py-4 ${accentSurface} ${accentBorder}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] tracking-[0.26em] text-muted">
              SIDE EXTRACTION // RESULTADO
            </p>
            <span
              className={`border px-2 py-0.5 text-[9px] tracking-[0.16em] ${accentBorder} ${accent}`}
            >
              {resultCauseLabel(cause)}
            </span>
          </div>

          <p className={`mt-3 text-[10px] tracking-[0.3em] ${accent}`}>
            {resultEyebrow(outcome)}
          </p>
          <h2
            className={`mt-1 text-2xl leading-tight tracking-[0.16em] ${accent} sm:text-3xl`}
          >
            {resultHeadline(outcome)}
          </h2>
          <p className="mt-2 text-[10px] leading-relaxed tracking-[0.14em] text-muted">
            {resultSubheadline(cause)}
          </p>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <dl className="grid grid-cols-3 gap-2">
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

          {stats.carried && (
            <section
              className="border border-cyan/40 bg-cyan/[0.04]"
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
                <StatCell
                  label="ITENS"
                  value={stats.carried.itemCount.toString()}
                  tone="text-ink"
                />
                <StatCell
                  label="PESO"
                  value={`${stats.carried.weightKg.toFixed(1)} KG`}
                  tone="text-ink"
                />
                <StatCell
                  label="VALOR"
                  value={`${Math.round(stats.carried.value)} CR`}
                  tone="text-amber"
                />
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
              className="border border-rust/45 bg-rust/[0.04]"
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
                <ul className="max-h-44 overflow-y-auto px-3 py-1">
                  {lostRows.map((row) => (
                    <li
                      key={row.defId}
                      className="flex items-center justify-between gap-3 border-b border-rust/15 py-1.5 last:border-b-0"
                      title={`${row.name} · ${row.defId}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[10px] tracking-[0.04em] text-ink">
                          {row.name}
                        </span>
                        <span className="block truncate text-[8px] tracking-[0.08em] text-muted/75">
                          {row.defId}
                        </span>
                      </span>
                      <span className="shrink-0 border border-rust/45 px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-rust">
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
            <div className="border border-dashed border-line px-3 py-5 text-center">
              <p className="text-[9px] tracking-[0.16em] text-muted">
                SEM REGISTRO DE CARGA
              </p>
              <p className="mt-1.5 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
                A mochila estava vazia no fim da incursão.
              </p>
            </div>
          )}

          {kitNotice && !stats.lost && (
            <p className="border border-dashed border-olive/40 px-3 py-2 text-center text-[8px] tracking-[0.12em] text-olive">
              {kitNotice}
            </p>
          )}
        </div>

        <footer className="border-t border-line px-5 py-4">
          <button
            type="button"
            onClick={() => gameBus.emit('cmd:goToBase', undefined)}
            className={`w-full border border-amber/60 bg-amber/5 px-4 py-3 text-[11px] tracking-[0.26em] text-amber transition-colors hover:border-amber hover:bg-amber/10 ${FOCUS_RING}`}
          >
            IR PARA A BASE
          </button>
          <p className="mt-2 text-center text-[8px] leading-relaxed tracking-[0.12em] text-muted/85">
            REARME NO ABRIGO E ESCOLHA O QUE LEVAR NA PRÓXIMA INCURSÃO
          </p>
        </footer>
      </section>
    </div>
  );
}
