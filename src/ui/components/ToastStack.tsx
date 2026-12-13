import { useCallback, useEffect, useState } from 'react';
import type { ToastPayload } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';

interface ToastEntry extends ToastPayload {
  readonly id: number;
}

interface ToneStyle {
  readonly label: string;
  readonly border: string;
  readonly tag: string;
  readonly bar: string;
}

const TONE_STYLE: Record<ToastPayload['tone'], ToneStyle> = {
  info: {
    label: 'INFO',
    border: 'border-line/90',
    tag: 'text-cyan',
    bar: 'bg-cyan',
  },
  success: {
    label: 'OK',
    border: 'border-olive/45',
    tag: 'text-olive',
    bar: 'bg-olive',
  },
  warning: {
    label: 'AVISO',
    border: 'border-amber/55',
    tag: 'text-amber',
    bar: 'bg-amber',
  },
  error: {
    label: 'ERRO',
    border: 'border-rust/60',
    tag: 'text-rust',
    bar: 'bg-rust',
  },
};

let toastSequence = 0;

export interface ToastStackProps {
  durationMs?: number;
  maxToasts?: number;
  className?: string;
}

/**
 * Notificações táticas compactas, fora do caminho do HUD.
 *
 * Ficam sob o canto superior direito (abaixo do `[F3] DBG`), com borda lateral
 * colorida de 4 px e entrada curta. Cada toast expira sozinho; o pai só mantém
 * a lista e a assinatura do Event Bus.
 */
export function ToastStack({
  durationMs = 3600,
  maxToasts = 4,
  className,
}: ToastStackProps) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  useEffect(() => {
    const unsubscribe = gameBus.on('ui:toast', (payload) => {
      toastSequence += 1;
      const entry: ToastEntry = { ...payload, id: toastSequence };

      setToasts((current) => {
        const next = [...current, entry];
        return next.length > maxToasts
          ? next.slice(next.length - maxToasts)
          : next;
      });
    });

    return unsubscribe;
  }, [maxToasts]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  return (
    <div
      className={`pointer-events-none absolute left-1/2 top-24 z-30 flex w-[24rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-1.5 ${
        className ?? ''
      }`}
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          toast={toast}
          durationMs={durationMs}
          onDismiss={dismiss}
        />
      ))}
    </div>
  );
}

function ToastItem({
  toast,
  durationMs,
  onDismiss,
}: {
  toast: ToastEntry;
  durationMs: number;
  onDismiss: (id: number) => void;
}) {
  const style = TONE_STYLE[toast.tone];

  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, onDismiss, toast.id]);

  return (
    <div
      className={`tac-hud animate-toast-in pointer-events-auto flex items-stretch gap-0 border ${style.border} shadow-[0_10px_30px_rgba(0,0,0,0.5)]`}
      role="status"
    >
      <div className={`w-1 shrink-0 ${style.bar}`} aria-hidden />
      <div className="min-w-0 flex-1 px-2.5 py-1.5">
        <p className={`text-[8px] tracking-[0.22em] ${style.tag}`}>
          {style.label}
        </p>
        <p className="mt-0.5 text-[10px] leading-snug text-ink">
          {toast.message}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dispensar aviso"
        className="shrink-0 self-start px-1.5 py-1 text-[12px] leading-none text-muted transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
      >
        ×
      </button>
    </div>
  );
}
