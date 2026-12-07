import type { AssetEntry } from '../../shared/assets';

export type CatalogBadge = 'FALLBACK' | 'LOADED' | 'FAILED';

const BADGE_CLASSES: Record<CatalogBadge, string> = {
  FALLBACK: 'border-amber/50 text-amber',
  LOADED: 'border-cyan/50 text-cyan',
  FAILED: 'border-rust/60 text-rust',
};

interface CatalogCardProps {
  entry: AssetEntry;
  badge: CatalogBadge;
  selected: boolean;
  onSelect: (key: string) => void;
}

export function CatalogCard({ entry, badge, selected, onSelect }: CatalogCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(entry.key)}
      aria-pressed={selected}
      title={`${entry.key} — ${entry.width}×${entry.height}`}
      className={[
        'flex flex-col gap-1 border p-2 text-left transition-colors',
        selected ? 'border-cyan/70 bg-cyan/10' : 'border-line bg-panel-2 hover:border-muted/60',
      ].join(' ')}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="break-all text-[9px] leading-tight text-ink">{entry.key}</span>
        <span
          aria-hidden="true"
          className="mt-0.5 h-3 w-3 shrink-0 border border-line"
          style={{ backgroundColor: entry.fallback.color }}
        />
      </span>

      <span className="flex items-center justify-between gap-2 text-[9px] text-muted">
        <span className="truncate">{entry.category}</span>
        <span className="shrink-0">
          {entry.width}×{entry.height}
        </span>
      </span>

      <span
        className={`self-start border px-1.5 py-px text-[8px] tracking-[0.14em] ${BADGE_CLASSES[badge]}`}
      >
        {badge}
      </span>
    </button>
  );
}
