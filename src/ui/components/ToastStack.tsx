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
    border: 'border-line',
    tag: 'text-cyan',
    bar: 'bg-cyan',
  },
  success: {
    label: 'OK',
    border: 'border-olive/50',
    tag: 'text-olive',
    bar: 'bg-olive',
  },
  warning: {
    label: 'AVISO',
    border: 'border-amber/50',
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
 * Pilha de toasts disparados pelo Phaser em `ui:toast`. Cada toast expira
 * sozinho; o componente pai só mantém a lista e a assinatura do Event Bus.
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
      className={`pointer-events-none absolute bottom-6 left-1/2 z-40 flex w-[30rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-2 ${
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
      className={`pointer-events-auto flex items-start gap-2 border border-l-2 bg-panel/95 px-2.5 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.45)] ${style.border}`}
      role="status"
    >
      <div className={`mt-0.5 h-4 w-0.5 shrink-0 ${style.bar}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={`text-[8px] tracking-[0.22em] ${style.tag}`}>{style.label}</p>
        <p className="mt-0.5 text-[10px] leading-snug text-ink">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dispensar aviso"
        className="shrink-0 px-1 text-[12px] leading-none text-muted transition-colors hover:text-ink"
      >
        ×
      </button>
    </div>
  );
}
