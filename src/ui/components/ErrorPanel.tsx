interface ErrorPanelProps {
  message: string;
  onRetry?: () => void;
}

export function ErrorPanel({ message, onRetry }: ErrorPanelProps) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-void/90 p-6">
      <div className="pointer-events-auto w-[min(34rem,90vw)] border border-rust/70 bg-panel p-6">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <span className="text-[11px] tracking-[0.3em] text-rust">FALHA NO BOOT</span>
          <span className="text-[10px] tracking-[0.2em] text-muted">SIDE EXTRACTION</span>
        </div>

        <p className="mt-5 text-sm text-ink">O jogo não conseguiu iniciar.</p>
        <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-words border border-line bg-void p-3 text-xs leading-relaxed text-muted">
          {message}
        </pre>

        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-5 border border-cyan/60 px-4 py-2 text-[11px] tracking-[0.2em] text-cyan transition-colors hover:bg-cyan/10"
          >
            TENTAR NOVAMENTE
          </button>
        )}
      </div>
    </div>
  );
}
