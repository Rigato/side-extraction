import { gameBus } from '../../shared/gameBus';
import { useFocusTrap } from '../hooks/useFocusTrap';

export interface DeathOverlayProps {
  className?: string;
}

/**
 * Overlay de morte do operador: bloqueia o gameplay pausado pelo Phaser e
 * oferece o respawn. A mochila já foi perdida pela cena; stash e loadout
 * continuam intactos.
 */
export function DeathOverlay({ className }: DeathOverlayProps) {
  const dialogRef = useFocusTrap<HTMLElement>();

  return (
    <div
      ref={dialogRef}
      className={`pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 ${
        className ?? ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Operador morto"
    >
      <section className="w-full max-w-[30rem] border border-rust/60 bg-panel/95 p-6 shadow-[0_0_0_1px_rgba(8,10,9,0.8),0_24px_80px_rgba(0,0,0,0.65)]">
        <p className="text-[10px] tracking-[0.3em] text-rust">SIGNAL LOST</p>
        <h2 className="mt-2 text-2xl tracking-[0.16em] text-ink">OPERADOR MORTO</h2>

        <p className="mt-4 border-t border-line pt-4 text-[10px] leading-relaxed tracking-[0.1em] text-muted">
          MOCHILA E CINTO PERDIDOS · EQUIPAMENTO PRESERVADO. O conteúdo da
          mochila e do cinto ficou no setor; armadura, cinto, mochila equipada,
          armas e stash permanecem com o operador. Respawn restaura HP,
          inimigos, containers e loot.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 text-[9px] tracking-[0.14em]">
          <div className="border border-line px-2 py-2">
            <p className="text-muted">MOCHILA / CINTO</p>
            <p className="mt-1 text-rust">CONTEÚDO PERDIDO</p>
          </div>
          <div className="border border-line px-2 py-2">
            <p className="text-muted">EQUIPAMENTO / STASH</p>
            <p className="mt-1 text-olive">PRESERVADOS</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => gameBus.emit('debug:resetRoom', undefined)}
          className="mt-5 w-full border border-amber/60 px-4 py-3 text-[11px] tracking-[0.26em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
        >
          RESPAWN [BACKSPACE]
        </button>
      </section>
    </div>
  );
}
