import { useEffect, useState } from 'react';
import { inventoryCommands } from '../hooks/useInventory';

/** Janela de confirmação armada, igual ao `DiscardAction`/RESET SAVE. */
const CONFIRM_WINDOW_MS = 3000;

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

export interface HardResetActionProps {
  className?: string;
}

/**
 * HARD RESET temporário (confirmação armada de 2 cliques).
 *
 * Apaga todas as chaves de save/estado do perfil (principal, backup,
 * corrompido e auxiliares) e restaura o perfil padrão. Fica disponível no
 * Abrigo e no overlay do inventário, inclusive durante a raid com a stash
 * travada. Preferências de áudio não são tocadas.
 */
export function HardResetAction({ className }: HardResetActionProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) {
      return;
    }

    const timer = window.setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      return;
    }

    setArmed(false);
    inventoryCommands.hardReset();
  };

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className ?? ''}`}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={armed}
        aria-label={armed ? 'Confirmar HARD RESET do perfil' : 'HARD RESET'}
        title={
          armed
            ? 'Segundo clique apaga TODAS as chaves de save do perfil e restaura o perfil padrão.'
            : 'HARD RESET: apaga todo o save do perfil (2 cliques para confirmar). Áudio é preservado.'
        }
        className={`border px-2 py-1.5 text-[8px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
          armed
            ? 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
            : 'border-line text-muted hover:border-rust/60 hover:text-rust'
        }`}
      >
        {armed ? 'CONFIRMAR HARD RESET?' : 'HARD RESET'}
      </button>
      <p
        className={`text-[8px] tracking-[0.08em] ${
          armed ? 'text-rust' : 'text-muted/80'
        }`}
        aria-live="polite"
      >
        {armed ? 'CLIQUE DE NOVO · APAGA TODO O SAVE · 3 S' : 'PERFIL ZERADO'}
      </p>
    </div>
  );
}
