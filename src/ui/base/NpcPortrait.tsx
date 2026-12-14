import { useCatalog } from '../hooks/useCatalog';
import { uiAssetUrl } from '../inventory/itemAssetMap';

export interface NpcPortraitProps {
  /** Chave do catálogo (ex.: `ui_portrait_medic`). */
  portraitKey: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
}

/**
 * Retrato de NPC lido exclusivamente do `asset_catalog.json`, com silhueta
 * geométrica/SVG obrigatória quando a chave P3 ainda não está publicada ou
 * está `available:false`.
 */
export function NpcPortrait({
  portraitKey,
  alt,
  width = 72,
  height = 84,
  className,
}: NpcPortraitProps) {
  const catalog = useCatalog().catalog;
  const entry = catalog?.assets?.[portraitKey] ?? null;
  const available = entry?.available === true;
  const logicalWidth = entry?.width ?? 96;
  const logicalHeight = entry?.height ?? 112;

  return (
    <span
      className={`relative inline-flex shrink-0 items-end justify-center overflow-hidden border border-line/70 bg-void/40 ${className ?? ''}`}
      style={{ width, height }}
    >
      {available && entry ? (
        <img
          src={uiAssetUrl(entry.path)}
          alt={alt}
          draggable={false}
          width={logicalWidth}
          height={logicalHeight}
          className="pointer-events-none max-h-full max-w-full select-none object-contain"
        />
      ) : (
        <svg
          role="img"
          aria-label={alt}
          viewBox="0 0 48 56"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="square"
          className="h-full w-full p-1 text-amber/80"
        >
          <circle cx="24" cy="17" r="8" />
          <path d="M9 52c1-13 6-21 15-21s14 8 15 21" />
          <path d="M17 24h14M20 31h8" />
        </svg>
      )}
    </span>
  );
}
