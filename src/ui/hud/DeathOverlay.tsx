import { gameBus } from '../../shared/gameBus';
import { TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';

export interface DeathOverlayProps {
  className?: string;
}

/**
 * Overlay de morte do operador (SIGNAL LOST).
 *
 * Bloqueia o gameplay pausado pelo Phaser e oferece o respawn. A mochila já foi
 * perdida pela cena; stash e loadout continuam intactos. Mantém o dialog, o
 * foco preso no CTA e o rótulo histórico `RESPAWN [BACKSPACE]`.
 */
export function DeathOverlay({ className }: DeathOverlayProps) {
  const dialogRef = useFocusTrap<HTMLElement>();

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel="Operador morto"
        accent="rust"
        eyebrow="SIGNAL LOST"
        title="OPERADOR MORTO"
        subtitle="LINK COM O SETOR ENCERRADO · RELATÓRIO EM PROCESSAMENTO"
        headerClassName="tac-hazard bg-rust/[0.07]"
        className="w-full max-h-[92dvh] max-w-[30rem]"
        bodyClassName="p-5"
        footer={
          <button
            type="button"
            onClick={() => gameBus.emit('debug:resetRoom', undefined)}
            className="w-full border border-amber/70 bg-amber/15 px-4 py-3 text-[11px] font-semibold tracking-[0.26em] text-amber transition-colors hover:border-amber hover:bg-amber/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            RESPAWN [BACKSPACE]
          </button>
        }
      >
        <p className="border-l-2 border-rust/60 pl-3 text-[10px] leading-relaxed tracking-[0.08em] text-muted">
          MOCHILA E CINTO PERDIDOS · EQUIPAMENTO PRESERVADO. O conteúdo da
          mochila e do cinto ficou no setor; armadura, cinto, mochila equipada,
          armas e stash permanecem com o operador. Respawn restaura HP, inimigos,
          containers e loot.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 text-[9px] tracking-[0.12em]">
          <div className="border border-rust/40 bg-rust/[0.04] px-2.5 py-2">
            <p className="text-muted">MOCHILA / CINTO</p>
            <p className="mt-1 flex items-center gap-1 font-semibold text-rust">
              <span aria-hidden>✕</span> CONTEÚDO PERDIDO
            </p>
          </div>
          <div className="border border-olive/40 bg-olive/[0.04] px-2.5 py-2">
            <p className="text-muted">EQUIPAMENTO / STASH</p>
            <p className="mt-1 flex items-center gap-1 font-semibold text-olive">
              <span aria-hidden>✓</span> PRESERVADOS
            </p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 text-[8px] tracking-[0.1em]">
          <div className="border border-line/70 bg-void/35 px-2 py-1.5">
            <p className="text-muted">HP</p>
            <p className="mt-0.5 text-rust">0</p>
          </div>
          <div className="border border-line/70 bg-void/35 px-2 py-1.5">
            <p className="text-muted">CONDIÇÃO</p>
            <p className="mt-0.5 text-rust">KIA</p>
          </div>
          <div className="border border-line/70 bg-void/35 px-2 py-1.5">
            <p className="text-muted">RESPAWN</p>
            <p className="mt-0.5 text-amber">PRONTO</p>
          </div>
        </div>
      </TerminalFrame>
    </div>
  );
}
