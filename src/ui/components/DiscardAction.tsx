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

export interface DiscardActionProps {
  /** Container de origem do item; o backend remove a pilha inteira. */
  from: ContainerId;
  instanceId: string;
  /** Nome legível do item, usado em aria-label/título. */
  itemLabel: string;
  className?: string;
}

/**
 * Descarte com confirmação armada de 2 cliques.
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
  }, [from, instanceId]);

  const containerLabel = CONTAINER_LABEL[from];

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      return;
    }

    setArmed(false);
    gameBus.emit('cmd:discardItem', { from, instanceId });
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={armed}
        aria-label={
          armed
            ? `Confirmar descarte de ${itemLabel} da ${containerLabel.toLowerCase()}`
            : `Descartar ${itemLabel} da ${containerLabel.toLowerCase()}`
        }
        title={
          armed
            ? 'Segundo clique confirma o descarte permanente da pilha inteira.'
            : 'Primeiro clique arma a confirmação por 3 segundos.'
        }
        className={`w-full border px-2 py-1.5 text-[9px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
          armed
            ? 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
            : 'border-line text-muted hover:border-rust/60 hover:text-rust'
        }`}
      >
        {armed ? 'CONFIRMAR DESCARTE?' : 'DESCARTAR'}
      </button>

      <p
        className={`mt-1 text-[8px] leading-relaxed tracking-[0.08em] ${
          armed ? 'text-rust' : 'text-muted/85'
        }`}
        aria-live="polite"
      >
        {armed
          ? `CLIQUE DE NOVO PARA CONFIRMAR · ${containerLabel} · 3 S`
          : `PERMANENTE · ${containerLabel}`}
      </p>
    </div>
  );
}
