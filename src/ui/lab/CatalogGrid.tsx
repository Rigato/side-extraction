import type { AssetEntry } from '../../shared/assets';
import { CatalogCard, type CatalogBadge } from './CatalogCard';

interface CatalogGridProps {
  assets: AssetEntry[];
  failedKeys: readonly string[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}

function badgeFor(entry: AssetEntry, failedKeys: readonly string[]): CatalogBadge {
  if (!entry.available) {
    return 'FALLBACK';
  }
  return failedKeys.includes(entry.key) ? 'FAILED' : 'LOADED';
}

export function CatalogGrid({ assets, failedKeys, selectedKey, onSelect }: CatalogGridProps) {
  if (assets.length === 0) {
    return (
      <p className="border border-line bg-panel-2 p-3 text-[10px] leading-relaxed text-muted">
        CATÁLOGO VAZIO OU AINDA CARREGANDO…
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-2 min-[1750px]:grid-cols-2">
      {assets.map((entry) => (
        <CatalogCard
          key={entry.key}
          entry={entry}
          badge={badgeFor(entry, failedKeys)}
          selected={selectedKey === entry.key}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
