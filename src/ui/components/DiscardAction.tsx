import { useEffect, useState } from 'react';
import { gameBus } from '../../shared/gameBus';
import type { ContainerId } from '../../shared/items';

/** Janela de confirmação armada, igual ao RESET GERAL do DebugHud. */
const CONFIRM_WINDOW_MS = 3000;

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const CONTAINER_LABEL: Record<ContainerId, string> = {
  stash: 'STASH',
  backpack: 'MOCHILA',
  belt: 'CINTO',
};

/** `discard` = descarte permanente da Base; `drop` = largar no chão na raid. */
export type DiscardActionMode = 'discard' | 'drop';

export interface DiscardActionProps {
  /** Container de origem do item; o backend remove a pilha inteira. */
  from: ContainerId;
  instanceId: string;
  /** Nome legível do item, usado em aria-label/título. */
  itemLabel: string;
  /**
   * P5.6: `drop` (raid) muda rótulos/avisos para largar no chão; o comando
   * emitido continua `cmd:discardItem` — o backend decide pelo modo da run.
   * Padrão `discard` (Base) mantém os textos atuais.
   */
  mode?: DiscardActionMode;
  className?: string;
}

/**
 * Descarte (ou largar no chão) com confirmação armada de 2 cliques.
 *
 * O primeiro clique arma o botão por 3 s; o segundo confirma e emite
 * `cmd:discardItem` (a instância inteira, inclusive a pilha). O timeout ou a
 * troca do item selecionado desarmam. É intencionalmente independente de
 * `ItemDetails`: o descarte é um comando direto do Event Bus, como no
 * RESET GERAL do DebugHud.
 */
export function DiscardAction({
  from,
  instanceId,
  itemLabel,
  mode = 'discard',
  className,
}: DiscardActionProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) {
      return;
    }

    const timer = window.setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  // Trocar a seleção (ou o container) sempre desarma a confirmação.
  useEffect(() => {
    setArmed(false);
  }, [from, instanceId, mode]);

  const containerLabel = CONTAINER_LABEL[from];
  const isDrop = mode === 'drop';

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      return;
    }

    setArmed(false);
    gameBus.emit('cmd:discardItem', { from, instanceId });
  };

  const ariaLabel = isDrop
    ? armed
      ? `Confirmar largar ${itemLabel} da ${containerLabel.toLowerCase()} no chão`
      : `Largar ${itemLabel} da ${containerLabel.toLowerCase()} no chão`
    : armed
      ? `Confirmar descarte de ${itemLabel} da ${containerLabel.toLowerCase()}`
      : `Descartar ${itemLabel} da ${containerLabel.toLowerCase()}`;

  const title = isDrop
    ? armed
      ? 'Segundo clique confirma que o item será largado no chão.'
      : 'Primeiro clique arma a confirmação por 3 segundos.'
    : armed
      ? 'Segundo clique confirma o descarte permanente da pilha inteira.'
      : 'Primeiro clique arma a confirmação por 3 segundos.';

  const buttonLabel = isDrop
    ? armed
      ? 'CONFIRMAR LARGAR?'
      : 'LARGAR NO CHÃO'
    : armed
      ? 'CONFIRMAR DESCARTE?'
      : 'DESCARTAR';

  const footer = armed
    ? `CLIQUE DE NOVO PARA CONFIRMAR · ${containerLabel} · 3 S`
    : isDrop
      ? `CAI NO CHÃO · ${containerLabel}`
      : `PERMANENTE · ${containerLabel}`;

  return (
    <div className={className}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={armed}
        aria-label={ariaLabel}
        title={title}
        className={`w-full border px-2 py-1.5 text-[9px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
          armed
            ? isDrop
              ? 'border-amber bg-amber/15 text-amber hover:bg-amber/25'
              : 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
            : isDrop
              ? 'border-line text-muted hover:border-amber/60 hover:text-amber'
              : 'border-line text-muted hover:border-rust/60 hover:text-rust'
        }`}
      >
        {buttonLabel}
      </button>

      <p
        className={`mt-1 text-[8px] leading-relaxed tracking-[0.08em] ${
          armed
            ? isDrop
              ? 'text-amber'
              : 'text-rust'
            : 'text-muted/85'
        }`}
        aria-live="polite"
      >
        {footer}
      </p>
    </div>
  );
}
