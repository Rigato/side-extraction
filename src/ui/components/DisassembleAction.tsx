import { useEffect, useState } from 'react';
import { gameBus } from '../../shared/gameBus';
import {
  CATALOG_ICON_KEYS,
  CatalogIcon,
  DisassembleGlyph,
} from './CraftIcons';

/** Janela de confirmação armada, igual ao `DiscardAction`/RESET GERAL. */
const CONFIRM_WINDOW_MS = 3000;

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

export interface DisassembleActionProps {
  /** Instância da Mochila que será convertida em sucata/eletrônicos. */
  instanceId: string;
  /** Nome legível do item, usado em aria-label/título. */
  itemLabel: string;
  /** Prévia determinística do rendimento (ex.: `2× Sucata`). */
  yieldLabel?: string | null;
  className?: string;
}

/**
 * Desmontagem com confirmação armada de 2 cliques — funciona por ponteiro e
 * teclado (o `<button>` responde a Enter/Espaço). O primeiro clique arma por
 * 3 s; o segundo emite `cmd:disassembleItem`. O backend valida a origem e
 * preserva o item se o resultado não couber.
 */
export function DisassembleAction({
  instanceId,
  itemLabel,
  yieldLabel,
  className,
}: DisassembleActionProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) {
      return;
    }

    const timer = window.setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  // Trocar a seleção desarma qualquer confirmação pendente.
  useEffect(() => {
    setArmed(false);
  }, [instanceId]);

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      return;
    }

    setArmed(false);
    gameBus.emit('cmd:disassembleItem', { instanceId });
  };

  const ariaLabel = armed
    ? `Confirmar desmontagem de ${itemLabel}`
    : `Desmontar ${itemLabel} da mochila`;

  return (
    <div className={className}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={armed}
        aria-label={ariaLabel}
        title={
          armed
            ? 'Segundo clique confirma a desmontagem; o backend preserva o item se o resultado não couber.'
            : `Primeiro clique arma a confirmação por 3 segundos.${
                yieldLabel ? ` Rendimento: ${yieldLabel}.` : ''
              }`
        }
        className={`flex w-full items-center justify-center gap-1.5 border px-2 py-1.5 text-[9px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
          armed
            ? 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
            : 'border-line text-muted hover:border-rust/60 hover:text-rust'
        }`}
      >
        <CatalogIcon
          iconKey={CATALOG_ICON_KEYS.disassemble}
          alt="Desmontagem"
          width={32}
          height={32}
          fallback={<DisassembleGlyph />}
        />
        {armed ? 'CONFIRMAR DESMONTAGEM?' : 'DESMONTAR'}
      </button>

      <p
        className={`mt-1 text-[8px] leading-relaxed tracking-[0.08em] ${
          armed ? 'text-rust' : 'text-muted/85'
        }`}
        aria-live="polite"
      >
        {armed
          ? 'CLIQUE DE NOVO PARA CONFIRMAR · 3 S'
          : (yieldLabel ?? 'CONVERTE O ITEM EM MATERIAIS MAIS COMPACTOS')}
      </p>
    </div>
  );
}
