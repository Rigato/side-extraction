import type { KeyboardEvent, ReactNode, Ref } from 'react';

export type TerminalAccent = 'cyan' | 'amber' | 'rust' | 'olive' | 'ink';

const ACCENT_BORDER: Record<TerminalAccent, string> = {
  cyan: 'border-cyan/45',
  amber: 'border-amber/55',
  rust: 'border-rust/55',
  olive: 'border-olive/45',
  ink: 'border-line/80',
};

const ACCENT_TEXT: Record<TerminalAccent, string> = {
  cyan: 'text-cyan',
  amber: 'text-amber',
  rust: 'text-rust',
  olive: 'text-olive',
  ink: 'text-ink',
};

const ACCENT_LINE: Record<TerminalAccent, string> = {
  cyan: 'bg-cyan/70',
  amber: 'bg-amber/70',
  rust: 'bg-rust/70',
  olive: 'bg-olive/70',
  ink: 'bg-line-hi/70',
};

/** Cantoneira discreta de chassi (4 vértices). */
function CornerBracket({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const place =
    position === 'tl'
      ? 'left-[-1px] top-[-1px] border-l-2 border-t-2'
      : position === 'tr'
        ? 'right-[-1px] top-[-1px] border-r-2 border-t-2'
        : position === 'bl'
          ? 'bottom-[-1px] left-[-1px] border-b-2 border-l-2'
          : 'bottom-[-1px] right-[-1px] border-b-2 border-r-2';

  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute h-3.5 w-3.5 border-line-hi/80 ${place}`}
    />
  );
}

export interface TerminalFrameProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  /** Badges compactos do cabeçalho (seed, rev, carga). */
  badges?: ReactNode;
  /** Ações extras no canto direito do cabeçalho. */
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  accent?: TerminalAccent;
  className?: string;
  bodyClassName?: string;
  headerClassName?: string;
  /** Ref do nó com `role="dialog"` (focus trap dos overlays). */
  frameRef?: Ref<HTMLElement>;
  role?: string;
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaBusy?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Chassi de terminal industrial compartilhado pelos overlays.
 *
 * Borda de chassi + filete metálico no topo, cantoneiras discretas e estrutura
 * `header / corpo rolável / footer` sempre visível. O `<section>` interno pode
 * receber `role="dialog"` e a ref do `useFocusTrap` sem que os overlays
 * dupliquem a moldura visual.
 */
export function TerminalFrame({
  eyebrow,
  title,
  subtitle,
  badges,
  actions,
  footer,
  children,
  accent = 'cyan',
  className,
  bodyClassName,
  headerClassName,
  frameRef,
  role,
  ariaModal,
  ariaLabel,
  ariaBusy,
  onKeyDown,
}: TerminalFrameProps) {
  return (
    <section
      ref={frameRef}
      role={role}
      aria-modal={ariaModal || undefined}
      aria-label={ariaLabel}
      aria-busy={ariaBusy || undefined}
      onKeyDown={onKeyDown}
      className={`tac-chassis tac-topline pointer-events-auto relative flex max-h-full min-h-0 w-full flex-col ${className ?? ''}`}
    >
      <CornerBracket position="tl" />
      <CornerBracket position="tr" />
      <CornerBracket position="bl" />
      <CornerBracket position="br" />

      <header
        className={`relative flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2.5 ${ACCENT_BORDER[accent]} ${headerClassName ?? ''}`}
      >
        <span
          aria-hidden
          className={`absolute inset-x-0 top-0 h-0.5 ${ACCENT_LINE[accent]}`}
        />
        <div className="min-w-0">
          {eyebrow && (
            <p className="truncate text-[10px] tracking-[0.26em] text-muted">
              {eyebrow}
            </p>
          )}
          <h2 className="mt-0.5 truncate text-sm font-semibold uppercase tracking-[0.18em] text-ink">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 truncate text-[9px] tracking-[0.12em] text-muted/85">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {badges}
          {actions}
        </div>
      </header>

      <div
        className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName ?? 'p-4'}`}
      >
        {children}
      </div>

      {footer && (
        <footer className="shrink-0 border-t border-line/80 bg-surface-0/45 px-4 py-2.5">
          {footer}
        </footer>
      )}
    </section>
  );
}

/** Badge compacto de cabeçalho (seed, rev, contagem), com tom semântico. */
export function TerminalBadge({
  children,
  tone = 'ink',
  title,
  className,
}: {
  children: ReactNode;
  tone?: TerminalAccent;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`shrink-0 border px-2 py-1 text-[9px] leading-none tracking-[0.14em] ${ACCENT_BORDER[tone]} ${ACCENT_TEXT[tone]} ${className ?? ''}`}
    >
      {children}
    </span>
  );
}
