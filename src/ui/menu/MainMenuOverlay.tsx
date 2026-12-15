/**
 * WP4.1 — Menu Principal Noir Industrial.
 *
 * O React nunca toca uma cena Phaser: selecionar um slot apenas publica
 * `cmd:selectSlot` no GameBus tipado (e marca o slot ativo no módulo puro de
 * saves). As cenas decidem entrar SEMPRE na Base. O `SettingsOverlay` global
 * do App é aberto pelo mesmo hook das outras telas (`openSettings`).
 */
import { useState } from 'react';
import type { SaveSlotId } from '../../shared/persistence';
import { gameBus } from '../../shared/gameBus';
import {
  createSlotSave,
  deleteSlotSave,
  migrateLegacySaveToSlot1,
  readAllSlotSummaries,
  resolveSlotStorage,
  setActiveSlot,
  summarizeSlotSave,
  type SaveSlotSummary,
  type SlotStorage,
} from '../../shared/saveSlots';
import { emitUiClick } from '../audio/uiSfx';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { openSettings } from '../hooks/useSettings';
import { SaveSlotIcon } from './SaveSlotIcon';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const ACTION = `border px-4 py-2 text-[10px] font-semibold tracking-[0.18em] transition-colors ${FOCUS_RING}`;

export interface MainMenuOverlayProps {
  /** Storage injetável para testes/preview; omisso ⇒ localStorage do browser. */
  readonly storage?: SlotStorage | null;
  /** Handler de seleção; omisso ⇒ publica `cmd:selectSlot` no GameBus. */
  readonly onSelectSlot?: (slot: SaveSlotId, fresh: boolean) => void;
}

function formatSavedAt(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return `${date.toLocaleDateString('pt-BR')} ${date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function selectSlotDefault(slot: SaveSlotId, fresh: boolean): void {
  setActiveSlot(slot);
  gameBus.publishActiveSlot(slot);
  gameBus.emit('cmd:selectSlot', { slot, fresh });
}

/**
 * Tela inicial do boot padrão. Três cards independentes (`slot-1..3`) com
 * resumo do perfil e ações JOGAR / NOVO SAVE / APAGAR (confirmação armada).
 */
export function MainMenuOverlay({
  storage,
  onSelectSlot,
}: MainMenuOverlayProps) {
  const dialogRef = useFocusTrap<HTMLElement>();
  const resolved = storage === undefined ? resolveSlotStorage() : storage;
  const [summaries, setSummaries] = useState<readonly SaveSlotSummary[]>(() => {
    migrateLegacySaveToSlot1(resolved);
    return readAllSlotSummaries(resolved);
  });
  const [armedDelete, setArmedDelete] = useState<SaveSlotId | null>(null);
  const [armedNew, setArmedNew] = useState<SaveSlotId | null>(null);

  const refresh = (): void => setSummaries(readAllSlotSummaries(resolved));
  const select = onSelectSlot ?? selectSlotDefault;

  const handlePlay = (summary: SaveSlotSummary): void => {
    emitUiClick(0.7);
    if (summary.status !== 'ready') {
      createSlotSave(resolved, summary.slot);
    }
    select(summary.slot, false);
  };

  const handleNew = (slot: SaveSlotId): void => {
    if (armedNew !== slot) {
      setArmedNew(slot);
      return;
    }
    emitUiClick(0.7);
    setArmedNew(null);
    createSlotSave(resolved, slot);
    select(slot, true);
  };

  const handleDelete = (slot: SaveSlotId): void => {
    if (armedDelete !== slot) {
      setArmedDelete(slot);
      return;
    }
    emitUiClick(0.4);
    setArmedDelete(null);
    setArmedNew(null);
    deleteSlotSave(resolved, slot);
    refresh();
  };

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-void/95 p-3 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Menu Principal"
      ref={dialogRef}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(217,164,65,0.10),transparent_55%)]"
      />

      <div className="relative flex w-full max-w-[min(96vw,72rem)] flex-col gap-5">
        <header className="text-center">
          <p className="text-[10px] tracking-[0.42em] text-muted">
            PROTOCOLO DE EXTRAÇÃO SUBTERRÂNEA // NOIR INDUSTRIAL
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-[0.26em] text-amber drop-shadow-[0_2px_10px_rgba(217,164,65,0.25)] md:text-5xl">
            SIDE EXTRACTION
          </h1>
          <p className="mt-2 text-[10px] tracking-[0.2em] text-muted/80">
            SELECIONE UM PERFIL · A INCURSÃO COMEÇA SEMPRE NO ABRIGO
          </p>
        </header>

        <div className="grid gap-3 md:grid-cols-3">
          {summaries.map((summary) => {
            const info = summary.save ? summarizeSlotSave(summary.save) : null;
            const isEmpty = summary.status === 'empty';
            return (
              <section
                key={summary.slot}
                className="tac-chassis tac-topline relative flex min-h-[13rem] flex-col gap-2 p-4"
              >
                <div className="flex items-center gap-2">
                  <SaveSlotIcon size={30} />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold tracking-[0.2em] text-ink">
                      {summary.label}
                    </h2>
                    <p
                      className={`text-[9px] tracking-[0.2em] ${
                        summary.status === 'ready'
                          ? 'text-olive'
                          : summary.status === 'corrupt'
                            ? 'text-rust'
                            : 'text-muted'
                      }`}
                    >
                      {isEmpty
                        ? 'VAZIO'
                        : summary.status === 'corrupt'
                          ? 'DADOS CORROMPIDOS'
                          : 'PERFIL ÍNTEGRO'}
                    </p>
                  </div>
                  {info?.abandoned && (
                    <span className="shrink-0 border border-rust/70 bg-rust/15 px-1.5 py-1 text-[8px] tracking-[0.14em] text-rust">
                      RAID ABANDONADA
                    </span>
                  )}
                </div>

                <div className="min-h-[6.5rem] flex-1 border border-line/60 bg-surface-0/35 p-2 text-[10px] leading-relaxed tracking-[0.08em] text-muted">
                  {info ? (
                    <ul className="space-y-0.5">
                      <li>
                        NÍVEL {info.level.toString().padStart(2, '0')} ·{' '}
                        <span className="tabular-nums">{info.xp} XP</span>
                      </li>
                      <li>
                        CRÉDITOS <span className="text-amber tabular-nums">{info.credits} CR</span>
                      </li>
                      <li>
                        EXTRAÇÕES <span className="tabular-nums">{info.extractions}</span>
                      </li>
                      <li>BIOMA: {info.biome}</li>
                      <li>ÚLTIMO SAVE: {formatSavedAt(info.savedAt)}</li>
                    </ul>
                  ) : (
                    <p className="text-[9px] tracking-[0.16em] text-muted/80">
                      {summary.status === 'corrupt'
                        ? 'BACKUP INVÁLIDO — O SLOT PODE SER RECRIADO COM NOVO SAVE.'
                        : 'NENHUM OPERADOR REGISTRADO. INICIE UMA NOVA INCURSÃO.'}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handlePlay(summary)}
                    className={`${ACTION} border-amber/70 bg-amber/15 text-amber hover:border-amber hover:bg-amber/25`}
                  >
                    {isEmpty || summary.status === 'corrupt' ? 'NOVO SAVE' : 'JOGAR'}
                  </button>
                  {!isEmpty && summary.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => handleNew(summary.slot)}
                      className={`${ACTION} border-line/80 text-muted hover:border-rust/70 hover:text-rust`}
                    >
                      {armedNew === summary.slot ? 'CONFIRMAR NOVO SAVE' : 'NOVO SAVE'}
                    </button>
                  )}
                  {!isEmpty && (
                    <button
                      type="button"
                      onClick={() => handleDelete(summary.slot)}
                      className={`${ACTION} ${
                        armedDelete === summary.slot
                          ? 'border-rust bg-rust/25 text-rust'
                          : 'border-line/70 text-muted/70 hover:border-rust hover:text-rust'
                      }`}
                    >
                      {armedDelete === summary.slot ? 'CONFIRMAR APAGAMENTO' : 'APAGAR'}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
          <p className="text-[9px] tracking-[0.14em] text-muted/70">
            APAGAR EXIGE 2 CLIQUES · CADA SLOT TEM PRINCIPAL, BACKUP E CÓPIA DE
            CORRUPÇÃO ISOLADOS
          </p>
          <button
            type="button"
            onClick={() => {
              emitUiClick(0.6);
              openSettings();
            }}
            className={`${ACTION} border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10`}
          >
            CONFIGURAÇÕES
          </button>
        </footer>
      </div>
    </div>
  );
}
